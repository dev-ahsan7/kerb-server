import express from 'express';
import { BEFORE_COLLECTION } from '../lib/constants.js';
import { verifyRole, verifyToken } from '../middleware/auth.js';
import Payment from '../models/Payment.js';
import Request from '../models/Request.js';

const router = express.Router();

// Totals for the customer dashboard, only from their own requests
router.get('/stats', verifyToken, verifyRole('customer'), async (req, res) => {
  const customerId = req.user._id;

  const [byStatus, [waste], [paid], upcoming, recent] = await Promise.all([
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
  });
});

export default router;
