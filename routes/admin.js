import express from 'express';
import { getCenterStats } from '../lib/center-stats.js';
import { getLastMonths, round } from '../lib/helpers.js';
import { verifyRole, verifyToken } from '../middleware/auth.js';
import Payment from '../models/Payment.js';
import Request from '../models/Request.js';
import User from '../models/User.js';

const router = express.Router();

// Every route in this file is for the admin only
router.use(verifyToken, verifyRole('admin'));

// Turns a date into its month in Bangladesh, for example 2026-12
const monthOf = (field) => ({
  $dateToString: { format: '%Y-%m', date: field, timezone: 'Asia/Dhaka' },
});

// Numbers and charts for the overview
router.get('/stats', async (req, res) => {
  const [
    byRole,
    byStatus,
    requestMonths,
    revenueMonths,
    wasteMonths,
    byCategory,
    byArea,
    byCenter,
    [waste],
  ] = await Promise.all([
    User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
    Request.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Request.aggregate([{ $group: { _id: monthOf('$createdAt'), count: { $sum: 1 } } }]),
    Payment.aggregate([
      { $match: { status: 'PAID' } },
      { $group: { _id: monthOf('$paidAt'), amount: { $sum: '$amount' } } },
    ]),
    // collectionDate is text like 2026-12-18, so the month is its first 7 letters
    Request.aggregate([
      { $match: { collectionDate: { $type: 'string' } } },
      {
        $group: {
          _id: { $substrBytes: ['$collectionDate', 0, 7] },
          weight: { $sum: { $sum: '$items.actualWeight' } },
        },
      },
    ]),

    // Kilos of every waste type, with the photo of the category
    Request.aggregate([
      { $unwind: '$items' },
      { $match: { 'items.actualWeight': { $gt: 0 } } },
      {
        $group: {
          _id: '$items.categoryId',
          name: { $last: '$items.name' },
          weight: { $sum: '$items.actualWeight' },
        },
      },
      {
        $lookup: {
          from: 'categories',
          localField: '_id',
          foreignField: '_id',
          as: 'category',
        },
      },
      { $sort: { weight: -1 } },
    ]),

    Request.aggregate([
      {
        $group: {
          _id: '$areaId',
          name: { $last: '$areaName' },
          city: { $last: '$city' },
          requests: { $sum: 1 },
          weight: { $sum: { $sum: '$items.actualWeight' } },
        },
      },
      { $lookup: { from: 'areas', localField: '_id', foreignField: '_id', as: 'area' } },
      { $sort: { weight: -1, requests: -1 } },
    ]),

    getCenterStats(),

    Request.aggregate([
      { $unwind: '$items' },
      {
        $group: {
          _id: null,
          collected: { $sum: '$items.actualWeight' },
          recycled: { $sum: '$items.recyclableWeight' },
          notRecycled: { $sum: '$items.nonRecyclableWeight' },
        },
      },
    ]),
  ]);

  const countUsers = (role) => byRole.find((item) => item._id === role)?.count ?? 0;
  const countRequests = (status) => byStatus.find((item) => item._id === status)?.count ?? 0;

  // Months without requests or payments still get a place in the charts
  const monthly = getLastMonths(12).map((month) => ({
    month,
    requests: requestMonths.find((item) => item._id === month)?.count ?? 0,
    revenue: round(revenueMonths.find((item) => item._id === month)?.amount ?? 0),
    weight: round(wasteMonths.find((item) => item._id === month)?.weight ?? 0),
  }));

  res.send({
    customers: countUsers('customer'),
    operators: countUsers('operator'),
    requests: byStatus.reduce((sum, item) => sum + item.count, 0),
    pending: countRequests('REQUESTED'),
    scheduled: countRequests('SCHEDULED'),
    completed: countRequests('COMPLETED'),
    wasteCollected: round(waste?.collected ?? 0),
    wasteRecycled: round(waste?.recycled ?? 0),
    wasteNotRecycled: round(waste?.notRecycled ?? 0),
    revenue: round(revenueMonths.reduce((sum, item) => sum + item.amount, 0)),
    monthly,
    byStatus: byStatus.map((item) => ({ status: item._id, count: item.count })),
    byCategory: byCategory.map((item) => ({
      _id: item._id,
      name: item.category[0]?.name ?? item.name,
      image: item.category[0]?.image,
      weight: round(item.weight),
    })),
    byArea: byArea.map((item) => ({
      _id: item._id,
      name: item.area[0]?.name ?? item.name,
      city: item.area[0]?.city ?? item.city,
      requests: item.requests,
      weight: round(item.weight),
    })),
    byCenter,
  });
});

export default router;
