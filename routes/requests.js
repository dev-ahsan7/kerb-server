import crypto from 'crypto';
import express from 'express';
import mongoose from 'mongoose';
import { BEFORE_COLLECTION, MAX_DAYS_AHEAD, MAX_WEIGHT, TIME_SLOTS } from '../lib/constants.js';
import { cleanText, getDate, isDate, isPhone, isPhoto, isText, round } from '../lib/helpers.js';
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

  const estimatedFee = round(
    requestItems.reduce((sum, item) => sum + item.estimatedWeight * item.pricePerKg, 0),
  );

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
    estimatedFee,
    status: 'REQUESTED',
    paymentStatus: 'UNPAID',
    history: [{ status: 'REQUESTED', at: new Date() }],
  });

  res.status(201).send(request);
});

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
