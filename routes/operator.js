import express from 'express';
import mongoose from 'mongoose';
import { getCategoryStats } from '../lib/category-stats.js';
import {
  MAX_DAYS_AHEAD,
  MAX_WEIGHT,
  OPERATOR_TODO,
  PAGE_SIZE,
  REQUEST_STATUSES,
  TIME_SLOTS,
} from '../lib/constants.js';
import {
  cleanText,
  escapeRegex,
  formatDay,
  formatPrice,
  getDate,
  getFee,
  getLastMonths,
  isDate,
  isPhoto,
  round,
  setStatus,
} from '../lib/helpers.js';
import { notifyAdmins, notifyCustomer } from '../lib/notify.js';
import { verifyRole, verifyToken } from '../middleware/auth.js';
import RecyclingCenter from '../models/RecyclingCenter.js';
import Request from '../models/Request.js';

const router = express.Router();

// Every route in this file is for operators, and only shows their own requests
router.use(verifyToken, verifyRole('operator'));

// The operator can move a pickup, then the new date and time count
const addPickupTime = {
  $addFields: {
    pickupDate: { $ifNull: ['$scheduledDate', '$preferredDate'] },
    slotOrder: { $indexOfArray: [TIME_SLOTS, { $ifNull: ['$scheduledSlot', '$timeSlot'] }] },
  },
};

// Numbers and charts for the overview
router.get('/stats', async (req, res) => {
  const operatorId = req.user._id;

  const [byStatus, [waste], months, byCategory, upcoming] = await Promise.all([
    Request.aggregate([
      { $match: { operatorId } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    Request.aggregate([
      { $match: { operatorId } },
      { $unwind: '$items' },
      {
        $group: {
          _id: null,
          collected: { $sum: '$items.actualWeight' },
          recycled: { $sum: '$items.recyclableWeight' },
        },
      },
    ]),
    // collectionDate is text like 2026-12-18, so the month is its first 7 letters
    Request.aggregate([
      { $match: { operatorId, collectionDate: { $type: 'string' } } },
      {
        $group: {
          _id: { $substrBytes: ['$collectionDate', 0, 7] },
          pickups: { $sum: 1 },
          weight: { $sum: { $sum: '$items.actualWeight' } },
        },
      },
    ]),
    getCategoryStats({ operatorId }),
    // The next pickups, on the same day the morning comes first
    Request.aggregate([
      { $match: { operatorId, status: { $in: ['APPROVED', 'SCHEDULED'] } } },
      addPickupTime,
      { $sort: { pickupDate: 1, slotOrder: 1, _id: 1 } },
      { $limit: 4 },
    ]),
  ]);

  const count = (...statuses) =>
    byStatus
      .filter((item) => statuses.includes(item._id))
      .reduce((sum, item) => sum + item.count, 0);

  res.send({
    assigned: byStatus.reduce((sum, item) => sum + item.count, 0),
    new: count('APPROVED'),
    scheduled: count('SCHEDULED'),
    // Picked up, but not finished yet
    collected: count('COLLECTED', 'AWAITING_PAYMENT', 'PAID'),
    completed: count('COMPLETED'),
    wasteCollected: round(waste?.collected ?? 0),
    wasteRecycled: round(waste?.recycled ?? 0),
    // Months without a pickup still get a place in the charts
    monthly: getLastMonths(6).map((month) => {
      const item = months.find((one) => one._id === month);
      return { month, pickups: item?.pickups ?? 0, weight: round(item?.weight ?? 0) };
    }),
    byCategory,
    upcoming,
  });
});

// A list of my requests with search, status filter, sorting and pages
const sendList = (statuses) => async (req, res) => {
  const { status, sort } = req.query;
  const search = cleanText(req.query.search, 50);

  const filter = { operatorId: req.user._id, status: { $in: statuses } };
  if (search) {
    const text = new RegExp(escapeRegex(search), 'i');
    filter.$or = [
      { requestNumber: text },
      { 'customer.name': text },
      { address: text },
      { areaName: text },
    ];
  }

  // The filter buttons show how many requests each status has
  const counts = await Request.aggregate([
    { $match: filter },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
  const byStatus = counts.map((item) => ({ status: item._id, count: item.count }));

  const isFiltered = statuses.includes(status);
  if (isFiltered) {
    filter.status = status;
  }
  const total = byStatus
    .filter((item) => !isFiltered || item.status === status)
    .reduce((sum, item) => sum + item.count, 0);
  const totalPages = Math.max(Math.ceil(total / PAGE_SIZE), 1);
  const page = Math.min(Math.max(parseInt(req.query.page) || 1, 1), totalPages);

  // Open work comes first with the earliest day on top, after that the newest pickups
  let order = { isTodo: -1, dayOrder: 1, slotOrder: 1, _id: 1 };
  if (sort === 'newest') order = { pickupDate: -1, slotOrder: -1, _id: -1 };
  if (sort === 'oldest') order = { pickupDate: 1, slotOrder: 1, _id: 1 };

  const requests = await Request.aggregate([
    { $match: filter },
    addPickupTime,
    {
      $addFields: {
        isTodo: { $in: ['$status', OPERATOR_TODO] },
        day: { $toLong: { $toDate: '$pickupDate' } },
      },
    },
    { $addFields: { dayOrder: { $cond: ['$isTodo', '$day', { $multiply: ['$day', -1] }] } } },
    { $sort: order },
    { $skip: (page - 1) * PAGE_SIZE },
    { $limit: PAGE_SIZE },
    { $unset: ['isTodo', 'day', 'dayOrder', 'slotOrder'] },
  ]);

  res.send({ requests, byStatus, total, page, totalPages });
};

router.get('/requests', sendList(REQUEST_STATUSES));

// The waste is sorted after the payment
router.get('/recycling', sendList(['PAID', 'COMPLETED']));

// Only the active centers can be chosen
router.get('/recycling-centers', async (req, res) => {
  res.send(await RecyclingCenter.find({ isActive: true }).select('name').sort({ name: 1 }));
});

// Puts the request on req.request, but only if it belongs to this operator
const loadMyRequest = async (req, res, next) => {
  const request =
    mongoose.isValidObjectId(req.params.id) &&
    (await Request.findOne({ _id: req.params.id, operatorId: req.user._id }));
  if (!request) {
    return res.status(404).send({ message: 'Request not found' });
  }
  req.request = request;
  next();
};

router.get('/requests/:id', loadMyRequest, (req, res) => {
  res.send(req.request);
});

// Confirms the pickup time, or changes it before the collection
router.patch('/requests/:id/schedule', loadMyRequest, async (req, res) => {
  const { request } = req;
  const { scheduledDate, scheduledSlot } = req.body ?? {};

  if (!['APPROVED', 'SCHEDULED'].includes(request.status)) {
    return res.status(400).send({ message: 'This pickup can no longer be scheduled' });
  }
  if (
    !isDate(scheduledDate) ||
    scheduledDate < getDate() ||
    scheduledDate > getDate(MAX_DAYS_AHEAD)
  ) {
    return res.status(400).send({ message: 'Please choose a day in the next four weeks' });
  }
  if (!TIME_SLOTS.includes(scheduledSlot)) {
    return res.status(400).send({ message: 'Please choose a time slot' });
  }

  const isFirstTime = request.status === 'APPROVED';
  const isSameTime =
    request.scheduledDate === scheduledDate && request.scheduledSlot === scheduledSlot;

  request.scheduledDate = scheduledDate;
  request.scheduledSlot = scheduledSlot;
  if (isFirstTime) {
    setStatus(request, 'SCHEDULED');
  }
  await request.save();

  if (!isSameTime) {
    await notifyCustomer(
      request,
      isFirstTime ? 'Your pickup is confirmed' : 'Your pickup has a new time',
      `${request.operator.name} comes on ${formatDay(scheduledDate)}, ${scheduledSlot.replace('-', 'to')}.`,
    );
  }
  res.send(request);
});

// Saves the real weights and calculates the final fee.
// The operator can correct them until the fee is confirmed
router.patch('/requests/:id/collect', loadMyRequest, async (req, res) => {
  const { request } = req;
  const { weights, collectionDate, collectionNotes, proofImage } = req.body ?? {};

  if (!['SCHEDULED', 'COLLECTED'].includes(request.status)) {
    return res.status(400).send({ message: 'The weights can not be changed now' });
  }
  if (
    !isDate(collectionDate) ||
    collectionDate > getDate() ||
    collectionDate < getDate(0, request.createdAt)
  ) {
    return res.status(400).send({ message: 'Please choose the day you collected the waste' });
  }

  for (const item of request.items) {
    const weight = weights?.[item._id];
    if (typeof weight !== 'number' || !(weight >= 0 && weight <= MAX_WEIGHT)) {
      return res.status(400).send({ message: `Please enter the real weight of ${item.name}` });
    }

    item.actualWeight = round(weight);
    // With 0 kg there is nothing to sort later
    const isEmpty = item.actualWeight === 0;
    item.recyclableWeight = isEmpty ? 0 : undefined;
    item.nonRecyclableWeight = isEmpty ? 0 : undefined;
    item.processingStatus = isEmpty ? 'PROCESSED' : 'PENDING';
  }
  if (request.items.every((item) => item.actualWeight === 0)) {
    return res.status(400).send({ message: 'Please enter a weight for at least one waste type' });
  }

  // Uses the prices saved in the request, never a price from the form
  request.finalFee = getFee(request.items, 'actualWeight');
  request.collectionDate = collectionDate;
  request.collectionNotes = cleanText(collectionNotes, 500);
  request.proofImage = isPhoto(proofImage) ? proofImage : '';
  const isFirstTime = request.status === 'SCHEDULED';
  if (isFirstTime) {
    setStatus(request, 'COLLECTED');
  }
  await request.save();

  // Not again when the operator only corrects a weight
  if (isFirstTime) {
    const weight = round(request.items.reduce((sum, item) => sum + item.actualWeight, 0));
    await notifyCustomer(
      request,
      'We collected your waste',
      `It was ${weight} kg. We check the final fee and tell you when you can pay.`,
    );
  }
  res.send(request);
});

// The operator checked the fee, now the customer can pay it
router.patch('/requests/:id/confirm-fee', loadMyRequest, async (req, res) => {
  const { request } = req;
  if (request.status !== 'COLLECTED') {
    return res.status(400).send({ message: 'This fee can not be confirmed now' });
  }

  setStatus(request, 'AWAITING_PAYMENT');
  await request.save();

  await notifyCustomer(
    request,
    'Your final fee is ready',
    `Please pay ${formatPrice(request.finalFee)} by card.`,
  );
  res.send(request);
});

// Saves how much of one waste type can be recycled.
// The operator can correct it until the request is completed
router.patch('/requests/:id/items/:itemId/recycling', loadMyRequest, async (req, res) => {
  const { request } = req;
  const { recyclableWeight, nonRecyclableWeight, recyclingCenterId, processingNotes } =
    req.body ?? {};

  if (request.status !== 'PAID') {
    return res.status(400).send({ message: 'This waste can not be sorted now' });
  }
  const item = request.items.find((one) => one.id === req.params.itemId);
  if (!item) {
    return res.status(404).send({ message: 'Waste type not found in this request' });
  }

  const isWeight = (value) => typeof value === 'number' && value >= 0;
  if (
    !isWeight(recyclableWeight) ||
    !isWeight(nonRecyclableWeight) ||
    round(round(recyclableWeight) + round(nonRecyclableWeight)) !== item.actualWeight
  ) {
    return res
      .status(400)
      .send({ message: `The two weights must add up to ${item.actualWeight} kg` });
  }

  // The center is optional, but it has to be active
  let center = null;
  if (recyclingCenterId) {
    center =
      mongoose.isValidObjectId(recyclingCenterId) &&
      (await RecyclingCenter.findOne({ _id: recyclingCenterId, isActive: true }));
    if (!center) {
      return res.status(400).send({ message: 'Please choose an active recycling center' });
    }
  }

  item.recyclableWeight = round(recyclableWeight);
  item.nonRecyclableWeight = round(nonRecyclableWeight);
  item.recyclingCenterId = center?._id;
  item.recyclingCenterName = center?.name;
  item.processingNotes = cleanText(processingNotes, 500);
  item.processingStatus = 'PROCESSED';
  item.processedAt = new Date();
  await request.save();
  res.send(request);
});

// Every waste type is sorted, the request is finished
router.patch('/requests/:id/complete', loadMyRequest, async (req, res) => {
  const { request } = req;
  if (request.status !== 'PAID') {
    return res.status(400).send({ message: 'Only a paid request can be completed' });
  }
  if (request.items.some((item) => item.processingStatus !== 'PROCESSED')) {
    return res.status(400).send({ message: 'Please sort every waste type first' });
  }

  setStatus(request, 'COMPLETED');
  await request.save();

  const sumOf = (field) => round(request.items.reduce((sum, item) => sum + item[field], 0));
  const result = `${sumOf('recyclableWeight')} of ${sumOf('actualWeight')} kg`;
  await notifyCustomer(request, 'Your waste is recycled', `We recycled ${result}. See the details.`);
  await notifyAdmins(request, 'Request completed', `${req.user.name} recycled ${result}.`);
  res.send(request);
});

export default router;
