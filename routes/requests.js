import crypto from 'crypto';
import express from 'express';
import mongoose from 'mongoose';
import {
  BEFORE_COLLECTION,
  MAX_DAYS_AHEAD,
  MAX_WEIGHT,
  PAGE_SIZE,
  REQUEST_STATUSES,
  TIME_SLOTS,
} from '../lib/constants.js';
import {
  cleanText,
  escapeRegex,
  formatDay,
  getDate,
  getFee,
  isDate,
  isPhone,
  isPhoto,
  isText,
  round,
  setStatus,
} from '../lib/helpers.js';
import { notifyAdmins, notifyOperator } from '../lib/notify.js';
import { verifyRole, verifyToken } from '../middleware/auth.js';
import Area from '../models/Area.js';
import Category from '../models/Category.js';
import Payment from '../models/Payment.js';
import Request from '../models/Request.js';

const router = express.Router();

// For example KB-261217-9F3A2C
const createRequestNumber = () => {
  const date = getDate().slice(2).replaceAll('-', '');
  return `KB-${date}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
};

// Send a pickup request
router.post('/', verifyToken, verifyRole('customer'), async (req, res) => {
  const { items, phone, address, areaId, preferredDate, timeSlot, instructions } = req.body ?? {};

  if (!Array.isArray(items) || items.length === 0 || items.length > 30) {
    return res.status(400).send({ message: 'Please select at least one waste type' });
  }
  if (!isPhone(phone)) {
    return res.status(400).send({ message: 'Please enter a valid phone number' });
  }
  if (!isText(address, 300)) {
    return res.status(400).send({ message: 'Please enter your pickup address' });
  }
  if (
    !isDate(preferredDate) ||
    preferredDate < getDate(1) ||
    preferredDate > getDate(MAX_DAYS_AHEAD)
  ) {
    return res.status(400).send({ message: 'Please choose a day in the next four weeks' });
  }
  if (!TIME_SLOTS.includes(timeSlot)) {
    return res.status(400).send({ message: 'Please choose a time slot' });
  }

  const area =
    mongoose.isValidObjectId(areaId) && (await Area.findOne({ _id: areaId, isActive: true }));
  if (!area) {
    return res.status(400).send({ message: 'We do not collect from this area right now' });
  }

  // Names and prices come from the database, never from the form
  const requestItems = [];
  for (const item of items) {
    const category =
      mongoose.isValidObjectId(item?.categoryId) &&
      (await Category.findOne({ _id: item.categoryId, isActive: true }));
    if (!category) {
      return res.status(400).send({ message: 'One of the waste types is no longer available' });
    }
    if (requestItems.some((added) => added.categoryId.equals(category._id))) {
      return res.status(400).send({ message: `${category.name} was added twice` });
    }

    const estimatedWeight = round(Number(item.estimatedWeight));
    if (!(estimatedWeight > 0 && estimatedWeight <= MAX_WEIGHT)) {
      return res.status(400).send({ message: `Please enter a valid weight for ${category.name}` });
    }

    requestItems.push({
      categoryId: category._id,
      name: category.name,
      pricePerKg: category.pricePerKg,
      estimatedWeight,
      description: cleanText(item.description, 300),
      image: isPhoto(item.image) ? item.image : '',
    });
  }

  const request = await Request.create({
    requestNumber: createRequestNumber(),
    customerId: req.user._id,
    customer: { name: req.user.name, email: req.user.email, phone: phone.trim() },
    items: requestItems,
    address: address.trim(),
    areaId: area._id,
    areaName: area.name,
    city: area.city,
    preferredDate,
    timeSlot,
    instructions: cleanText(instructions, 500),
    estimatedFee: getFee(requestItems, 'estimatedWeight'),
    status: 'REQUESTED',
    paymentStatus: 'UNPAID',
    history: [{ status: 'REQUESTED', at: new Date() }],
  });

  await notifyAdmins(
    request,
    'New pickup request',
    `${req.user.name} needs a pickup in ${area.name} on ${formatDay(preferredDate)}.`,
  );
  res.status(201).send(request);
});

// My requests, with search, status filter, sorting and pages
router.get('/', verifyToken, verifyRole('customer'), async (req, res) => {
  const { status, sort } = req.query;
  const search = cleanText(req.query.search, 50);

  const filter = { customerId: req.user._id };
  if (search) {
    const text = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ requestNumber: text }, { 'items.name': text }];
  }

  // The filter buttons show how many requests each status has
  const counts = await Request.aggregate([
    { $match: filter },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
  const byStatus = counts.map((item) => ({ status: item._id, count: item.count }));

  if (REQUEST_STATUSES.includes(status)) {
    filter.status = status;
  }
  const total = byStatus
    .filter((item) => !filter.status || item.status === filter.status)
    .reduce((sum, item) => sum + item.count, 0);
  const totalPages = Math.max(Math.ceil(total / PAGE_SIZE), 1);
  const page = Math.min(Math.max(parseInt(req.query.page) || 1, 1), totalPages);

  // The operator can move a pickup, then the new date counts
  const order = sort === 'oldest' ? 1 : -1;
  const requests = await Request.aggregate([
    { $match: filter },
    { $addFields: { pickupDate: { $ifNull: ['$scheduledDate', '$preferredDate'] } } },
    { $sort: { pickupDate: order, createdAt: order, _id: order } },
    { $skip: (page - 1) * PAGE_SIZE },
    { $limit: PAGE_SIZE },
  ]);

  res.send({ requests, byStatus, total, page, totalPages });
});

// Totals for the customer dashboard, only from their own requests
router.get('/stats', verifyToken, verifyRole('customer'), async (req, res) => {
  const customerId = req.user._id;

  const [byStatus, [waste], [paid], upcoming, recent, due] = await Promise.all([
    Request.aggregate([
      { $match: { customerId } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    Request.aggregate([
      { $match: { customerId } },
      { $unwind: '$items' },
      { $group: { _id: null, weight: { $sum: '$items.actualWeight' } } },
    ]),
    Payment.aggregate([
      { $match: { customerId, status: 'PAID' } },
      { $group: { _id: null, amount: { $sum: '$amount' } } },
    ]),
    Request.find({ customerId, status: { $in: BEFORE_COLLECTION } })
      .sort({ preferredDate: 1 })
      .limit(3),
    Request.find({ customerId }).sort({ createdAt: -1 }).limit(5),
    Request.find({ customerId, status: 'AWAITING_PAYMENT' }).sort({ updatedAt: 1 }),
  ]);

  const count = (status) => byStatus.find((item) => item._id === status)?.count ?? 0;

  res.send({
    total: byStatus.reduce((sum, item) => sum + item.count, 0),
    pending: count('REQUESTED'),
    scheduled: count('SCHEDULED'),
    completed: count('COMPLETED'),
    wasteCollected: waste?.weight ?? 0,
    amountPaid: paid?.amount ?? 0,
    byStatus: byStatus.map((item) => ({ status: item._id, count: item.count })),
    upcoming,
    recent,
    due,
  });
});

// One request, only if it belongs to this customer
const findMyRequest = (req) =>
  mongoose.isValidObjectId(req.params.id) &&
  Request.findOne({ _id: req.params.id, customerId: req.user._id });

router.get('/:id', verifyToken, verifyRole('customer'), async (req, res) => {
  const request = await findMyRequest(req);
  if (!request) {
    return res.status(404).send({ message: 'Request not found' });
  }
  res.send(request);
});

router.patch('/:id/cancel', verifyToken, verifyRole('customer'), async (req, res) => {
  const request = await findMyRequest(req);
  if (!request) {
    return res.status(404).send({ message: 'Request not found' });
  }
  if (!BEFORE_COLLECTION.includes(request.status)) {
    return res.status(400).send({ message: 'This request can no longer be cancelled' });
  }

  setStatus(request, 'CANCELLED');
  request.cancelledBy = 'customer';
  await request.save();

  await notifyOperator(
    request,
    'Pickup cancelled',
    `${request.customer.name} cancelled. You do not have to go there.`,
  );
  await notifyAdmins(request, 'Request cancelled', `${request.customer.name} cancelled the pickup.`);
  res.send(request);
});

export default router;
