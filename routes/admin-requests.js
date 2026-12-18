import express from 'express';
import mongoose from 'mongoose';
import {
  BEFORE_COLLECTION,
  PAGE_SIZE,
  PAYMENT_STATUSES,
  REQUEST_STATUSES,
} from '../lib/constants.js';
import { cleanText, escapeRegex, formatDay, isText, setStatus } from '../lib/helpers.js';
import { notifyCustomer, notifyOldOperator, notifyOperator } from '../lib/notify.js';
import { verifyRole, verifyToken } from '../middleware/auth.js';
import Notification from '../models/Notification.js';
import Payment from '../models/Payment.js';
import Request from '../models/Request.js';
import User from '../models/User.js';

const router = express.Router();

// Every route in this file is for the admin only
router.use(verifyToken, verifyRole('admin'));

// All requests, with search, filters, sorting and pages
router.get('/', async (req, res) => {
  const { status, payment, operator, sort } = req.query;
  const search = cleanText(req.query.search, 50);

  const filter = {};
  if (search) {
    const text = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ requestNumber: text }, { 'customer.name': text }];
  }
  if (PAYMENT_STATUSES.includes(payment)) {
    filter.paymentStatus = payment;
  }

  // For the details page of an operator
  if (mongoose.isValidObjectId(operator)) {
    filter.operatorId = new mongoose.Types.ObjectId(operator);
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

  const order = sort === 'oldest' ? 1 : -1;
  const requests = await Request.find(filter)
    .sort({ createdAt: order, _id: order })
    .skip((page - 1) * PAGE_SIZE)
    .limit(PAGE_SIZE);

  res.send({ requests, byStatus, total, page, totalPages });
});

// Puts the request on req.request, or stops with 404
const loadRequest = async (req, res, next) => {
  const request =
    mongoose.isValidObjectId(req.params.id) && (await Request.findById(req.params.id));
  if (!request) {
    return res.status(404).send({ message: 'Request not found' });
  }
  req.request = request;
  next();
};

// Only closed requests without collection or payment records can be deleted
const canDelete = async (request) =>
  ['REJECTED', 'CANCELLED'].includes(request.status) &&
  !request.collectionDate &&
  !(await Payment.exists({ requestId: request._id }));

router.get('/:id', loadRequest, async (req, res) => {
  const { request } = req;
  res.send({ ...request.toObject(), canDelete: await canDelete(request) });
});

// Active operators, with the pickups they already have on the same day
router.get('/:id/operators', loadRequest, async (req, res) => {
  const day = req.request.scheduledDate ?? req.request.preferredDate;

  const [operators, others] = await Promise.all([
    User.find({ role: 'operator', isActive: { $ne: false } }).sort({ name: 1 }),
    Request.find({ _id: { $ne: req.request._id }, status: { $in: ['APPROVED', 'SCHEDULED'] } }),
  ]);
  const sameDay = others.filter((item) => (item.scheduledDate ?? item.preferredDate) === day);

  res.send(
    operators.map((operator) => ({
      _id: operator._id,
      name: operator.name,
      pickups: sameDay.filter((item) => operator._id.equals(item.operatorId)).length,
    })),
  );
});

// Approves a new request, or gives an approved one to another operator
router.patch('/:id/assign', loadRequest, async (req, res) => {
  const { request } = req;
  const operatorId = req.body?.operatorId;

  if (!BEFORE_COLLECTION.includes(request.status)) {
    return res.status(400).send({ message: 'This request can no longer be assigned' });
  }
  const operator =
    mongoose.isValidObjectId(operatorId) &&
    (await User.findOne({ _id: operatorId, role: 'operator', isActive: { $ne: false } }));
  if (!operator) {
    return res.status(400).send({ message: 'Please choose an active operator' });
  }
  if (request.operatorId?.equals(operator._id)) {
    return res.status(400).send({ message: `${operator.name} already has this request` });
  }

  const oldOperatorId = request.operatorId;
  request.operatorId = operator._id;
  request.operator = { name: operator.name, email: operator.email, phone: operator.phone };
  // A new operator has to confirm the pickup time again
  request.scheduledDate = undefined;
  request.scheduledSlot = undefined;
  if (request.status !== 'APPROVED') {
    setStatus(request, 'APPROVED');
  }
  await request.save();

  if (oldOperatorId) {
    await notifyOldOperator(oldOperatorId, request);
    await notifyCustomer(
      request,
      'You have a new operator',
      `${operator.name} collects your waste now and will confirm the time.`,
    );
  } else {
    await notifyCustomer(
      request,
      'Your request is approved',
      `${operator.name} collects your waste and will confirm the time.`,
    );
  }
  await notifyOperator(
    request,
    'New pickup for you',
    `${request.customer.name} in ${request.areaName} asked for ${formatDay(request.preferredDate)}. Please confirm the time.`,
  );
  res.send(request);
});

router.patch('/:id/reject', loadRequest, async (req, res) => {
  const { request } = req;
  const reason = req.body?.reason;

  if (!BEFORE_COLLECTION.includes(request.status)) {
    return res.status(400).send({ message: 'This request can no longer be rejected' });
  }
  if (!isText(reason, 300)) {
    return res.status(400).send({ message: 'Please enter a reason, up to 300 characters' });
  }

  request.rejectionReason = reason.trim();
  setStatus(request, 'REJECTED');
  await request.save();

  await notifyCustomer(request, 'We can not collect this one', request.rejectionReason);
  await notifyOperator(
    request,
    'Pickup cancelled',
    `The request of ${request.customer.name} was rejected. You do not have to go there.`,
  );
  res.send(request);
});

router.patch('/:id/cancel', loadRequest, async (req, res) => {
  const { request } = req;
  if (!BEFORE_COLLECTION.includes(request.status)) {
    return res.status(400).send({ message: 'This request can no longer be cancelled' });
  }

  setStatus(request, 'CANCELLED');
  request.cancelledBy = 'admin';
  await request.save();

  await notifyCustomer(
    request,
    'Your pickup is cancelled',
    `We had to cancel your pickup on ${formatDay(request.scheduledDate ?? request.preferredDate)}.`,
  );
  await notifyOperator(
    request,
    'Pickup cancelled',
    `The pickup at ${request.customer.name} is cancelled. You do not have to go there.`,
  );
  res.send(request);
});

router.delete('/:id', loadRequest, async (req, res) => {
  if (!(await canDelete(req.request))) {
    return res.status(400).send({
      message: 'Only rejected or cancelled requests without records can be deleted',
    });
  }
  await req.request.deleteOne();
  // Their links would lead nowhere
  await Notification.deleteMany({ requestId: req.request._id });
  res.send({ message: 'Request deleted' });
});

export default router;
