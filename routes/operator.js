import express from 'express';
import { getCategoryStats } from '../lib/category-stats.js';
import { OPERATOR_TODO, PAGE_SIZE, REQUEST_STATUSES, TIME_SLOTS } from '../lib/constants.js';
import { cleanText, escapeRegex, getLastMonths, round } from '../lib/helpers.js';
import { verifyRole, verifyToken } from '../middleware/auth.js';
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

// My requests, with search, status filter, sorting and pages
router.get('/requests', async (req, res) => {
  const { status, sort } = req.query;
  const search = cleanText(req.query.search, 50);

  const filter = { operatorId: req.user._id };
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

  if (REQUEST_STATUSES.includes(status)) {
    filter.status = status;
  }
  const total = byStatus
    .filter((item) => !filter.status || item.status === filter.status)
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
});

export default router;
