import Notification from '../models/Notification.js';
import User from '../models/User.js';

// The request is already saved here, so a problem with
// a notification is only logged and does not stop anything
const send = async (userIds, link, request, title, message) => {
  try {
    await Notification.insertMany(
      userIds.map((userId) => ({
        userId,
        requestId: request._id,
        requestNumber: request.requestNumber,
        status: request.status,
        title,
        message,
        link,
      })),
    );
  } catch (error) {
    console.error('Could not save the notification', error);
  }
};

export const notifyCustomer = (request, title, message) =>
  send([request.customerId], `/dashboard/requests/${request._id}`, request, title, message);

// Does nothing when the request has no operator yet
export const notifyOperator = async (request, title, message) => {
  if (request.operatorId) {
    const link = `/operator/requests/${request._id}`;
    await send([request.operatorId], link, request, title, message);
  }
};

export const notifyAdmins = async (request, title, message) => {
  const admins = await User.find({ role: 'admin', isActive: { $ne: false } }).select('_id');
  const ids = admins.map((admin) => admin._id);
  await send(ids, `/admin/requests/${request._id}`, request, title, message);
};

// The operator can't open the request any more, so the old messages go away
export const notifyOldOperator = async (operatorId, request) => {
  await Notification.deleteMany({ userId: operatorId, requestId: request._id });
  await send(
    [operatorId],
    '/operator/requests',
    request,
    'Pickup given to someone else',
    `You do not have to go to ${request.customer.name} any more.`,
  );
};
