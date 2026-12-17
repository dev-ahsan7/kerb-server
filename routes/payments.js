import express from 'express';
import mongoose from 'mongoose';
import { CURRENCY, MIN_CARD_PAYMENT, PAGE_SIZE, TRANSACTION_STATUSES } from '../lib/constants.js';
import { cleanText, escapeRegex } from '../lib/helpers.js';
import { closePayment, confirmPayment, stripe } from '../lib/payments.js';
import { verifyRole, verifyToken } from '../middleware/auth.js';
import Payment from '../models/Payment.js';
import Request from '../models/Request.js';

const router = express.Router();
const RESULT_URL = `${process.env.CLIENT_URL}/dashboard/payments/result`;

// Every route here is for customers and only uses their own payments
router.use(verifyToken, verifyRole('customer'));

// The waste types come from the request, for the receipt
const addItems = [
  {
    $lookup: {
      from: 'requests',
      localField: 'requestId',
      foreignField: '_id',
      as: 'request',
      pipeline: [{ $project: { items: 1 } }],
    },
  },
  { $set: { items: { $first: '$request.items' } } },
  { $unset: 'request' },
];

// My payments, with search, status filter, sorting and pages
router.get('/', async (req, res) => {
  const { status, sort } = req.query;
  const search = cleanText(req.query.search, 50);

  const filter = { customerId: req.user._id };
  if (search) {
    const text = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ requestNumber: text }, { transactionId: text }, { method: text }];
  }

  const [counts, [paid], due] = await Promise.all([
    Payment.aggregate([
      { $match: filter },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    Payment.aggregate([
      { $match: { customerId: req.user._id, status: 'PAID' } },
      { $group: { _id: null, amount: { $sum: '$amount' } } },
    ]),
    Request.find({ customerId: req.user._id, status: 'AWAITING_PAYMENT' }).sort({ updatedAt: 1 }),
  ]);
  const byStatus = counts.map((item) => ({ status: item._id, count: item.count }));

  if (TRANSACTION_STATUSES.includes(status)) {
    filter.status = status;
  }
  const total = byStatus
    .filter((item) => !filter.status || item.status === filter.status)
    .reduce((sum, item) => sum + item.count, 0);
  const totalPages = Math.max(Math.ceil(total / PAGE_SIZE), 1);
  const page = Math.min(Math.max(parseInt(req.query.page) || 1, 1), totalPages);

  const order = sort === 'oldest' ? 1 : -1;
  const payments = await Payment.aggregate([
    { $match: filter },
    { $sort: { createdAt: order, _id: order } },
    { $skip: (page - 1) * PAGE_SIZE },
    { $limit: PAGE_SIZE },
    ...addItems,
  ]);

  res.send({ payments, byStatus, amountPaid: paid?.amount ?? 0, due, total, page, totalPages });
});

// Open a Stripe page for the final fee
router.post('/', async (req, res) => {
  const { requestId } = req.body ?? {};
  const request =
    mongoose.isValidObjectId(requestId) &&
    (await Request.findOne({ _id: requestId, customerId: req.user._id }));
  if (!request) {
    return res.status(404).send({ message: 'Request not found' });
  }
  if (request.status !== 'AWAITING_PAYMENT') {
    return res.status(400).send({ message: 'This request is not waiting for a payment' });
  }

  if (request.finalFee < MIN_CARD_PAYMENT) {
    return res.status(400).send({
      message: `Cards only work from ৳${MIN_CARD_PAYMENT}. Please contact us to pay this fee.`,
    });
  }

  // Use the last Stripe page again when it is still open,
  // so there are never two pages where the customer can pay
  const last = await Payment.findOne({ requestId: request._id }).sort({ createdAt: -1 });
  if (last) {
    const session = await stripe.checkout.sessions.retrieve(last.stripeSessionId);
    if (session.payment_status === 'paid') {
      await confirmPayment(session.id);
      return res.status(400).send({ message: 'This request is already paid' });
    }
    if (session.status === 'open') {
      await Payment.updateOne({ _id: last._id }, { status: 'PENDING' });
      await Request.updateOne(
        { _id: request._id, status: 'AWAITING_PAYMENT' },
        { paymentStatus: 'PENDING' },
      );
      return res.send({ url: session.url });
    }
    await closePayment(session.id, 'CANCELLED', 'The payment page expired.');
  }

  const session = await stripe.checkout.sessions.create(
    {
      mode: 'payment',
      allowed_payment_method_types: ['card'],
      customer_email: req.user.email,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: CURRENCY,
            unit_amount: Math.round(request.finalFee * 100),
            product_data: {
              name: `Waste collection ${request.requestNumber}`,
              description: request.items
                .map((item) => `${item.name} ${item.actualWeight} kg`)
                .join(', '),
            },
          },
        },
      ],
      metadata: { requestId: request._id.toString() },
      success_url: `${RESULT_URL}?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${RESULT_URL}?request=${request._id}`,
    },
    // Two fast clicks get the same Stripe page
    { idempotencyKey: `kerb-${request._id}-${last?._id ?? 'first'}` },
  );

  await Payment.updateOne(
    { stripeSessionId: session.id },
    {
      $setOnInsert: {
        requestId: request._id,
        requestNumber: request.requestNumber,
        customerId: req.user._id,
        amount: request.finalFee,
        currency: CURRENCY,
        status: 'PENDING',
      },
    },
    { upsert: true },
  );
  await Request.updateOne(
    { _id: request._id, status: 'AWAITING_PAYMENT' },
    { paymentStatus: 'PENDING' },
  );
  res.send({ url: session.url });
});

// The customer came back from Stripe, so check what really happened there
router.post('/result', async (req, res) => {
  const { sessionId, requestId } = req.body ?? {};
  const filter = { customerId: req.user._id };
  if (typeof sessionId === 'string') {
    filter.stripeSessionId = sessionId;
  } else if (mongoose.isValidObjectId(requestId)) {
    filter.requestId = requestId;
  } else {
    return res.status(404).send({ message: 'Payment not found' });
  }

  const payment = await Payment.findOne(filter).sort({ createdAt: -1 });
  if (!payment) {
    return res.status(404).send({ message: 'Payment not found' });
  }

  await confirmPayment(payment.stripeSessionId);

  // The "back" link on the Stripe page has no session id.
  // Close that page, or the customer could still pay there later.
  if (!filter.stripeSessionId && ['PENDING', 'FAILED'].includes(payment.status)) {
    const session = await stripe.checkout.sessions.retrieve(payment.stripeSessionId, {
      expand: ['payment_intent'],
    });
    if (session.status === 'open') {
      await stripe.checkout.sessions.expire(session.id);
    }
    if (session.payment_status !== 'paid') {
      const cardError = session.payment_intent?.last_payment_error?.message;
      await closePayment(
        session.id,
        cardError ? 'FAILED' : 'CANCELLED',
        cardError ?? 'You left the payment page.',
      );
    }
  }

  const [result] = await Payment.aggregate([{ $match: { _id: payment._id } }, ...addItems]);
  res.send(result);
});

export default router;
