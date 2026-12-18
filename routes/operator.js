import express from 'express';
import { getCategoryStats } from '../lib/category-stats.js';
import { TIME_SLOTS } from '../lib/constants.js';
import { getLastMonths, round } from '../lib/helpers.js';
import { verifyRole, verifyToken } from '../middleware/auth.js';
import Request from '../models/Request.js';

const router = express.Router();

// Every route in this file is for operators, and only shows their own requests
router.use(verifyToken, verifyRole('operator'));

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
      {
        $addFields: {
          pickupDate: { $ifNull: ['$scheduledDate', '$preferredDate'] },
          slotOrder: {
            $indexOfArray: [TIME_SLOTS, { $ifNull: ['$scheduledSlot', '$timeSlot'] }],
          },
        },
      },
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

export default router;
