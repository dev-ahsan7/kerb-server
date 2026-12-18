import mongoose from 'mongoose';
import { REQUEST_STATUSES } from '../lib/constants.js';

const { ObjectId } = mongoose.Schema.Types;

const notificationSchema = new mongoose.Schema(
  {
    userId: { type: ObjectId, ref: 'User', required: true },
    requestId: { type: ObjectId, ref: 'Request', required: true },
    requestNumber: String,
    // The status of the request at that moment, it decides the icon
    status: { type: String, enum: REQUEST_STATUSES },
    title: { type: String, required: true },
    message: { type: String, required: true },
    link: String,
    isRead: { type: Boolean, default: false },
  },
  { timestamps: true },
);

// The list of one user, newest first
notificationSchema.index({ userId: 1, createdAt: -1 });

export default mongoose.model('Notification', notificationSchema);
