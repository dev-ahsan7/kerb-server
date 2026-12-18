import express from 'express';
import mongoose from 'mongoose';
import { getCenterStats } from '../lib/center-stats.js';
import { PAGE_SIZE } from '../lib/constants.js';
import { cleanText, escapeRegex, isText } from '../lib/helpers.js';
import { verifyRole, verifyToken } from '../middleware/auth.js';
import RecyclingCenter from '../models/RecyclingCenter.js';
import Request from '../models/Request.js';

const router = express.Router();

// Every route in this file is for the admin only
router.use(verifyToken, verifyRole('admin'));

// Adds the kilos to a center, a new center has nothing yet
const addStats = (center, stats) => {
  const item = stats.find((one) => center._id.equals(one._id));
  return {
    ...center.toObject(),
    received: item?.received ?? 0,
    recycled: item?.recycled ?? 0,
    notRecycled: item?.notRecycled ?? 0,
  };
};

// All centers, also the inactive ones
router.get('/', async (req, res) => {
  const { status, sort } = req.query;
  const search = cleanText(req.query.search, 50);

  const filter = {};
  if (search) {
    const text = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: text }, { address: text }];
  }
  const [active, inactive] = await Promise.all([
    RecyclingCenter.countDocuments({ ...filter, isActive: true }),
    RecyclingCenter.countDocuments({ ...filter, isActive: false }),
  ]);

  let total = active + inactive;
  if (status === 'ACTIVE') {
    filter.isActive = true;
    total = active;
  }
  if (status === 'INACTIVE') {
    filter.isActive = false;
    total = inactive;
  }
  const totalPages = Math.max(Math.ceil(total / PAGE_SIZE), 1);
  const page = Math.min(Math.max(parseInt(req.query.page) || 1, 1), totalPages);

  const order = sort === 'oldest' ? 1 : -1;
  const [centers, stats] = await Promise.all([
    RecyclingCenter.find(filter)
      .sort({ createdAt: order, _id: order })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE),
    getCenterStats(),
  ]);

  res.send({
    centers: centers.map((center) => addStats(center, stats)),
    byStatus: [
      { status: 'ACTIVE', count: active },
      { status: 'INACTIVE', count: inactive },
    ],
    total,
    page,
    totalPages,
  });
});

// Puts the center on req.center, or stops with 404
const loadCenter = async (req, res, next) => {
  const center =
    mongoose.isValidObjectId(req.params.id) && (await RecyclingCenter.findById(req.params.id));
  if (!center) {
    return res.status(404).send({ message: 'Recycling center not found' });
  }
  req.center = center;
  next();
};

// Checks the form for a new center and for an existing one
const checkCenter = async (req, res, next) => {
  const { name, address, isActive } = req.body ?? {};

  let message = '';
  if (!isText(name, 60)) {
    message = 'Please enter a name, up to 60 characters';
  } else if (!isText(address, 200)) {
    message = 'Please enter an address, up to 200 characters';
  }
  if (message) {
    return res.status(400).send({ message });
  }

  const sameName = await RecyclingCenter.exists({
    _id: { $ne: req.center?._id },
    name: new RegExp(`^${escapeRegex(name.trim())}$`, 'i'),
  });
  if (sameName) {
    return res.status(400).send({ message: `There is already a center called ${name.trim()}` });
  }

  req.fields = { name: name.trim(), address: address.trim(), isActive: isActive !== false };
  next();
};

router.post('/', checkCenter, async (req, res) => {
  const center = await RecyclingCenter.create(req.fields);
  res.status(201).send(center);
});

router.get('/:id', loadCenter, async (req, res) => {
  const [stats, requests] = await Promise.all([
    getCenterStats(),
    Request.countDocuments({ 'items.recyclingCenterId': req.center._id }),
  ]);
  res.send({ ...addStats(req.center, stats), requests });
});

// Old recycling records keep the name they were saved with
router.patch('/:id', loadCenter, checkCenter, async (req, res) => {
  req.center.set(req.fields);
  await req.center.save();
  res.send(req.center);
});

router.delete('/:id', loadCenter, async (req, res) => {
  if (await Request.exists({ 'items.recyclingCenterId': req.center._id })) {
    return res.status(400).send({
      message: 'This center already got waste. You can turn it off instead.',
    });
  }
  await req.center.deleteOne();
  res.send({ message: 'Recycling center deleted' });
});

export default router;
