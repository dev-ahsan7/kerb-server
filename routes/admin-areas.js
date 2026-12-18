import express from 'express';
import mongoose from 'mongoose';
import { FINISHED, PAGE_SIZE } from '../lib/constants.js';
import { cleanText, escapeRegex, isText } from '../lib/helpers.js';
import { verifyRole, verifyToken } from '../middleware/auth.js';
import Area from '../models/Area.js';
import Request from '../models/Request.js';

const router = express.Router();

// Every route in this file is for the admin only
router.use(verifyToken, verifyRole('admin'));

// Finds the same text, also with other capital letters
const sameText = (text) => new RegExp(`^${escapeRegex(text)}$`, 'i');

// All areas, also the inactive ones
router.get('/', async (req, res) => {
  const { status, sort } = req.query;
  const search = cleanText(req.query.search, 50);

  const filter = {};
  if (search) {
    const text = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: text }, { city: text }, { description: text }];
  }
  const [active, inactive] = await Promise.all([
    Area.countDocuments({ ...filter, isActive: true }),
    Area.countDocuments({ ...filter, isActive: false }),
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
  const areas = await Area.find(filter)
    .sort({ createdAt: order, _id: order })
    .skip((page - 1) * PAGE_SIZE)
    .limit(PAGE_SIZE);

  // How many requests come from each area
  const counts = await Request.aggregate([{ $group: { _id: '$areaId', count: { $sum: 1 } } }]);

  res.send({
    areas: areas.map((area) => ({
      ...area.toObject(),
      requests: counts.find((item) => area._id.equals(item._id))?.count ?? 0,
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

// The cities we already have, as suggestions in the form
router.get('/cities', async (req, res) => {
  const cities = await Area.distinct('city');
  res.send(cities);
});

// Puts the area on req.area, or stops with 404
const loadArea = async (req, res, next) => {
  const area = mongoose.isValidObjectId(req.params.id) && (await Area.findById(req.params.id));
  if (!area) {
    return res.status(404).send({ message: 'Area not found' });
  }
  req.area = area;
  next();
};

// Checks the form for a new area and for an existing one
const checkArea = async (req, res, next) => {
  const { name, city, description, isActive } = req.body ?? {};

  let message = '';
  if (!isText(name, 40)) {
    message = 'Please enter a name, up to 40 characters';
  } else if (!isText(city, 40)) {
    message = 'Please enter a city or district, up to 40 characters';
  } else if (!isText(description, 200)) {
    message = 'Please enter a description, up to 200 characters';
  }
  if (message) {
    return res.status(400).send({ message });
  }

  // "dhaka" becomes "Dhaka" when we already have that city
  const others = { _id: { $ne: req.area?._id } };
  const sameCity = await Area.findOne({ ...others, city: sameText(city.trim()) });
  const fields = {
    name: name.trim(),
    city: sameCity?.city ?? city.trim(),
    description: description.trim(),
    isActive: isActive !== false,
  };

  if (await Area.exists({ ...others, name: sameText(fields.name), city: fields.city })) {
    return res.status(400).send({ message: `${fields.name} in ${fields.city} already exists` });
  }

  req.fields = fields;
  next();
};

router.post('/', checkArea, async (req, res) => {
  const area = await Area.create(req.fields);
  res.status(201).send(area);
});

router.get('/:id', loadArea, async (req, res) => {
  const [requests, open] = await Promise.all([
    Request.countDocuments({ areaId: req.area._id }),
    Request.countDocuments({ areaId: req.area._id, status: { $nin: FINISHED } }),
  ]);
  res.send({ ...req.area.toObject(), requests, open });
});

// Requests keep the area name they were booked with, so they do not change here
router.patch('/:id', loadArea, checkArea, async (req, res) => {
  req.area.set(req.fields);
  await req.area.save();
  res.send(req.area);
});

router.delete('/:id', loadArea, async (req, res) => {
  if (await Request.exists({ areaId: req.area._id })) {
    return res.status(400).send({
      message: 'This area is used in requests. You can turn it off instead.',
    });
  }
  await req.area.deleteOne();
  res.send({ message: 'Area deleted' });
});

export default router;
