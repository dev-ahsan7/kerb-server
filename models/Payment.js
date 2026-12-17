import mongoose from 'mongoose';
import { CURRENCY, TRANSACTION_STATUSES } from '../lib/constants.js';

const { ObjectId } = mongoose.Schema.Types;

const paymentSchema = new mongoose.Schema(
  {
    requestId: { type: ObjectId, ref: 'Request', required: true },
    requestNumber: { type: String, required: true },
    customerId: { type: ObjectId, ref: 'User', required: true, index: true },
    stripeSessionId: { type: String, required: true, unique: true },
    transactionId: String,
    amount: { type: Number, required: true },
    currency: { type: String, default: CURRENCY },
    method: String,
    status: { type: String, enum: TRANSACTION_STATUSES, default: 'PENDING' },
    failReason: String,
    paidAt: Date,
  },
  { timestamps: true },
);

// The database itself blocks a second successful payment for one request
paymentSchema.index(
  { requestId: 1 },
  { unique: true, partialFilterExpression: { status: 'PAID' } },
);
// and the same Stripe transaction can't be saved twice
paymentSchema.index(
  { transactionId: 1 },
  { unique: true, partialFilterExpression: { transactionId: { $type: 'string' } } },
);

export default mongoose.model('Payment', paymentSchema);
