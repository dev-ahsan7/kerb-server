import { hashPassword } from 'better-auth/crypto';
import express from 'express';
import mongoose from 'mongoose';
import { BEFORE_COLLECTION, FINISHED, PAGE_SIZE } from '../lib/constants.js';
import {
  cleanText,
  escapeRegex,
  getLastMonths,
  isEmail,
  isPhone,
  isText,
  round,
} from '../lib/helpers.js';
import { verifyRole, verifyToken } from '../middleware/auth.js';
import Request from '../models/Request.js';
import User from '../models/User.js';

const router = express.Router();

// Better Auth keeps the passwords and the logins in these two collections
const accounts = mongoose.connection.collection('account');
const sessions = mongoose.connection.collection('session');

// Every route in this file is for the admin only
router.use(verifyToken, verifyRole('admin'));

// Counts the requests of each operator
const requestCounts = {
  _id: '$operatorId',
  assigned: { $sum: 1 },
  open: { $sum: { $cond: [{ $in: ['$status', FINISHED] }, 0, 1] } },
  completed: { $sum: { $cond: [{ $eq: ['$status', 'COMPLETED'] }, 1, 0] } },
};

router.get('/', async (req, res) => {
  const { status, sort } = req.query;
  const search = cleanText(req.query.search, 50);

  const filter = { role: 'operator' };
  if (search) {
    const text = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: text }, { email: text }, { phone: text }];
  }
  const [active, inactive] = await Promise.all([
    User.countDocuments({ ...filter, isActive: { $ne: false } }),
    User.countDocuments({ ...filter, isActive: false }),
  ]);

  let total = active + inactive;
  if (status === 'ACTIVE') {
    filter.isActive = { $ne: false };
    total = active;
  }
  if (status === 'INACTIVE') {
    filter.isActive = false;
    total = inactive;
  }
  const totalPages = Math.max(Math.ceil(total / PAGE_SIZE), 1);
  const page = Math.min(Math.max(parseInt(req.query.page) || 1, 1), totalPages);

  const order = sort === 'oldest' ? 1 : -1;
  const operators = await User.find(filter)
    .sort({ createdAt: order, _id: order })
    .skip((page - 1) * PAGE_SIZE)
    .limit(PAGE_SIZE);

  const counts = await Request.aggregate([
    { $match: { operatorId: { $in: operators.map((operator) => operator._id) } } },
    { $group: requestCounts },
  ]);

  res.send({
    operators: operators.map((operator) => ({
      assigned: 0,
      open: 0,
      completed: 0,
      ...counts.find((item) => operator._id.equals(item._id)),
      ...operator.toObject(),
    })),
    byStatus: [
      { status: 'ACTIVE', count: active },
      { status: 'INACTIVE', count: inactive },
    ],
    total,
    page,
    totalPages,
  });
});

// Puts the operator on req.operator, or stops with 404
const loadOperator = async (req, res, next) => {
  const operator =
    mongoose.isValidObjectId(req.params.id) &&
    (await User.findOne({ _id: req.params.id, role: 'operator' }));
  if (!operator) {
    return res.status(404).send({ message: 'Operator not found' });
  }
  req.operator = operator;
  next();
};

// Checks the form for a new operator and for an existing one
const checkOperator = async (req, res, next) => {
  const { name, phone, password } = req.body ?? {};
  const email = cleanText(req.body?.email, 100).toLowerCase();

  let message = '';
  if (!isText(name, 60)) {
    message = 'Please enter the full name';
  } else if (!isEmail(email)) {
    message = 'Please enter a valid email';
  } else if (!isPhone(phone)) {
    message = 'Please enter a valid phone number';
  } else if (
    // An existing operator can keep the old password
    (!req.operator || password) &&
    (typeof password !== 'string' || password.length < 8 || password.length > 128)
  ) {
    message = 'Please enter a password with at least 8 characters';
  }
  if (message) {
    return res.status(400).send({ message });
  }
  if (await User.exists({ _id: { $ne: req.operator?._id }, email })) {
    return res.status(400).send({ message: 'Another account already has this email' });
  }

  req.fields = { name: name.trim(), email, phone: phone.trim(), updatedAt: new Date() };
  next();
};

// The same two documents Better Auth creates at sign up
router.post('/', checkOperator, async (req, res) => {
  const password = await hashPassword(req.body.password);
  const now = new Date();
  const operator = new User({
    ...req.fields,
    emailVerified: false,
    role: 'operator',
    isActive: true,
    createdAt: now,
  });

  // Both are saved, or none of them
  await mongoose.connection.transaction(async (session) => {
    await operator.save({ session });
    await accounts.insertOne(
      {
        accountId: operator._id.toString(),
        providerId: 'credential',
        userId: operator._id,
        password,
        createdAt: now,
        updatedAt: now,
      },
      { session },
    );
  });
  res.status(201).send(operator);
});

// The operator with their collection statistics
router.get('/:id', loadOperator, async (req, res) => {
  const { operator } = req;
  const [[stats], months] = await Promise.all([
    Request.aggregate([
      { $match: { operatorId: operator._id } },
      {
        $group: {
          ...requestCounts,
          collected: { $sum: { $sum: '$items.actualWeight' } },
          recycled: { $sum: { $sum: '$items.recyclableWeight' } },
          notRecycled: { $sum: { $sum: '$items.nonRecyclableWeight' } },
        },
      },
    ]),
    // collectionDate is text like 2026-12-18, so the month is its first 7 letters
    Request.aggregate([
      { $match: { operatorId: operator._id, collectionDate: { $type: 'string' } } },
      {
        $group: {
          _id: { $substrBytes: ['$collectionDate', 0, 7] },
          weight: { $sum: { $sum: '$items.actualWeight' } },
        },
      },
    ]),
  ]);

  res.send({
    ...operator.toObject(),
    assigned: stats?.assigned ?? 0,
    open: stats?.open ?? 0,
    completed: stats?.completed ?? 0,
    collected: round(stats?.collected ?? 0),
    recycled: round(stats?.recycled ?? 0),
    notRecycled: round(stats?.notRecycled ?? 0),
    monthly: getLastMonths(6).map((month) => ({
      month,
      value: round(months.find((item) => item._id === month)?.weight ?? 0),
    })),
  });
});

router.patch('/:id', loadOperator, checkOperator, async (req, res) => {
  const { operator } = req;
  const { password } = req.body;

  operator.set({ ...req.fields, isActive: req.body.isActive !== false });
  await operator.save();

  if (password) {
    await accounts.updateOne(
      { userId: operator._id, providerId: 'credential' },
      { $set: { password: await hashPassword(password), updatedAt: new Date() } },
    );
  }
  // Log the operator out everywhere
  if (password || !operator.isActive) {
    await sessions.deleteMany({ userId: operator._id });
  }

  // Customers see the new name and phone number on their next pickup
  const { name, email, phone } = operator;
  await Request.updateMany(
    { operatorId: operator._id, status: { $in: BEFORE_COLLECTION } },
    { operator: { name, email, phone } },
  );
  res.send(operator);
});

router.delete('/:id', loadOperator, async (req, res) => {
  const { _id } = req.operator;
  if (await Request.exists({ operatorId: _id })) {
    return res.status(400).send({
      message: 'This operator has requests. You can turn the account off instead.',
    });
  }
  await sessions.deleteMany({ userId: _id });
  await accounts.deleteMany({ userId: _id });
  await req.operator.deleteOne();
  res.send({ message: 'Operator deleted' });
});

export default router;
