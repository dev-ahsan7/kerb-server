import Stripe from 'stripe';
import { formatPrice } from './helpers.js';
import { notifyAdmins, notifyCustomer, notifyOperator } from './notify.js';
import Payment from '../models/Payment.js';
import Request from '../models/Request.js';

export const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

// The only place where a payment becomes PAID. It asks Stripe for the result,
// so nobody can fake it, and it is safe to run many times for one payment.
export const confirmPayment = async (sessionId) => {
  const payment = await Payment.findOne({ stripeSessionId: sessionId });
  if (!payment) return;

  if (payment.status !== 'PAID') {
    const session = await stripe.checkout.sessions.retrieve(sessionId, {
      expand: ['payment_intent.latest_charge'],
    });
    if (session.payment_status !== 'paid') return;

    const isCorrect =
      session.metadata.requestId === payment.requestId.toString() &&
      session.currency === payment.currency &&
      session.amount_total === Math.round(payment.amount * 100);
    if (!isCorrect) {
      await closePayment(sessionId, 'FAILED', 'The amount did not match. Please contact us.');
      return;
    }

    const card = session.payment_intent.latest_charge?.payment_method_details?.card;
    await Payment.updateOne(
      { _id: payment._id },
      {
        $set: {
          status: 'PAID',
          transactionId: session.payment_intent.id,
          method: card ? `${card.brand} •••• ${card.last4}` : 'card',
          paidAt: new Date(),
        },
        $unset: { failReason: '' },
      },
    );
  }

  // Only the first time finds AWAITING_PAYMENT here
  const request = await Request.findOneAndUpdate(
    { _id: payment.requestId, status: 'AWAITING_PAYMENT' },
    {
      $set: { status: 'PAID', paymentStatus: 'PAID' },
      $push: { history: { status: 'PAID', at: new Date() } },
      $inc: { __v: 1 },
    },
    { returnDocument: 'after' },
  );
  if (request) {
    const price = formatPrice(payment.amount);
    const { name } = request.customer;
    await notifyCustomer(request, 'Payment received', `Thank you, we got your ${price}.`);
    await notifyOperator(request, 'Ready to sort', `${name} paid. You can sort the waste now.`);
    await notifyAdmins(request, 'Payment received', `${name} paid ${price}.`);
  }
};

// The request stays unpaid, so the customer can try again
export const closePayment = async (sessionId, status, failReason) => {
  const payment = await Payment.findOneAndUpdate(
    { stripeSessionId: sessionId, status: 'PENDING' },
    { status, failReason },
  );
  if (payment) {
    await Request.updateOne(
      { _id: payment.requestId, status: 'AWAITING_PAYMENT' },
      { $set: { paymentStatus: status === 'FAILED' ? 'FAILED' : 'UNPAID' }, $inc: { __v: 1 } },
    );
  }
};

// Stripe calls this, also when the customer closes the tab right after paying
export const stripeWebhook = async (req, res) => {
  let event;
  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      req.headers['stripe-signature'],
      process.env.STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    return res.status(400).send({ message: 'Invalid Stripe signature' });
  }

  const { id, last_payment_error: cardError } = event.data.object;
  if (event.type === 'checkout.session.completed') {
    await confirmPayment(id);
  }
  if (event.type === 'checkout.session.expired') {
    await closePayment(id, 'CANCELLED', 'The payment page expired.');
  }
  // The card was declined, the customer can still use another one
  if (event.type === 'payment_intent.payment_failed') {
    const { data } = await stripe.checkout.sessions.list({ payment_intent: id });
    if (data.length > 0) {
      await closePayment(data[0].id, 'FAILED', cardError?.message ?? 'Your card was declined.');
    }
  }
  res.send({ received: true });
};
