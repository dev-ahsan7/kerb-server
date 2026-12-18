import express from 'express';
import mongoose from 'mongoose';
import { verifyToken } from '../middleware/auth.js';
import Notification from '../models/Notification.js';

const router = express.Router();

// For all three roles, everybody only gets their own notifications
router.use(verifyToken);

// The newest ones, ?limit=20 gives more
router.get('/', async (req, res) => {
  const userId = req.user._id;
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 100);

  const [notifications, unread, total] = await Promise.all([
    Notification.find({ userId }).sort({ createdAt: -1, _id: -1 }).limit(limit),
    Notification.countDocuments({ userId, isRead: false }),
    Notification.countDocuments({ userId }),
  ]);
  res.send({ notifications, unread, total });
});

router.patch('/read', async (req, res) => {
  await Notification.updateMany({ userId: req.user._id, isRead: false }, { isRead: true });
  res.send({ message: 'All notifications are read' });
});

router.patch('/:id/read', async (req, res) => {
  const notification =
    mongoose.isValidObjectId(req.params.id) &&
    (await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      { isRead: true },
    ));
  if (!notification) {
    return res.status(404).send({ message: 'Notification not found' });
  }
  res.send({ message: 'The notification is read' });
});

export default router;
