import mongoose from 'mongoose';
import { PAYMENT_STATUSES, REQUEST_STATUSES } from '../lib/constants.js';

const { ObjectId } = mongoose.Schema.Types;

// Name and price are copied from the category, so old requests
// stay the same when the admin edits a category later
const itemSchema = new mongoose.Schema({
  categoryId: { type: ObjectId, ref: 'Category', required: true },
  name: { type: String, required: true },
  pricePerKg: { type: Number, required: true },
  estimatedWeight: { type: Number, required: true },
  description: String,
  image: String,

  // Filled in by the operator
  actualWeight: Number,
  recyclableWeight: Number,
  nonRecyclableWeight: Number,
  recyclingCenterId: { type: ObjectId, ref: 'RecyclingCenter' },
  recyclingCenterName: String,
  processingNotes: String,
  processingStatus: { type: String, enum: ['PENDING', 'PROCESSED'], default: 'PENDING' },
  processedAt: Date,
});

const personSchema = new mongoose.Schema(
  { name: String, email: String, phone: String },
  { _id: false },
);

const requestSchema = new mongoose.Schema(
  {
    requestNumber: { type: String, required: true, unique: true },
    customerId: { type: ObjectId, ref: 'User', required: true, index: true },
    customer: personSchema,
    items: [itemSchema],

    address: { type: String, required: true },
    areaId: { type: ObjectId, ref: 'Area', required: true },
    areaName: String,
    city: String,
    preferredDate: { type: String, required: true },
    timeSlot: { type: String, required: true },
    instructions: String,

    estimatedFee: { type: Number, required: true },
    finalFee: Number,
    status: { type: String, enum: REQUEST_STATUSES, default: 'REQUESTED', index: true },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, default: 'UNPAID' },

    operatorId: { type: ObjectId, ref: 'User', index: true },
    operator: personSchema,
    scheduledDate: String,
    scheduledSlot: String,
    collectionDate: String,
    proofImage: String,
    collectionNotes: String,
    rejectionReason: String,
    cancelledBy: String,
    history: [{ _id: false, status: String, at: Date }],
  },
  // If two people change the same request at once, the second save fails
  { timestamps: true, optimisticConcurrency: true },
);

export default mongoose.model('Request', requestSchema);
