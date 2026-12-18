import express from 'express';
import mongoose from 'mongoose';
import { PAGE_SIZE } from '../lib/constants.js';
import { cleanText, escapeRegex, isPhoto, isText, round } from '../lib/helpers.js';
import { verifyRole, verifyToken } from '../middleware/auth.js';
import Category from '../models/Category.js';
import Request from '../models/Request.js';

const router = express.Router();

// Every route in this file is for the admin only
router.use(verifyToken, verifyRole('admin'));

// All categories, also the inactive ones
router.get('/', async (req, res) => {
  const { status, sort } = req.query;
  const search = cleanText(req.query.search, 50);

  const filter = {};
  if (search) {
    filter.name = new RegExp(escapeRegex(search), 'i');
  }
  const [active, inactive] = await Promise.all([
    Category.countDocuments({ ...filter, isActive: true }),
    Category.countDocuments({ ...filter, isActive: false }),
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
  const categories = await Category.find(filter)
    .sort({ createdAt: order, _id: order })
    .skip((page - 1) * PAGE_SIZE)
    .limit(PAGE_SIZE);

  // How many requests use each category
  const counts = await Request.aggregate([
    { $unwind: '$items' },
    { $group: { _id: '$items.categoryId', count: { $sum: 1 } } },
  ]);

  res.send({
    categories: categories.map((category) => ({
      ...category.toObject(),
      requests: counts.find((item) => category._id.equals(item._id))?.count ?? 0,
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

// Puts the category on req.category, or stops with 404
const loadCategory = async (req, res, next) => {
  const category =
    mongoose.isValidObjectId(req.params.id) && (await Category.findById(req.params.id));
  if (!category) {
    return res.status(404).send({ message: 'Category not found' });
  }
  req.category = category;
  next();
};

// Checks the form for a new category and for an existing one
const checkCategory = async (req, res, next) => {
  const { name, description, image, examples, pricePerKg, isActive } = req.body ?? {};
  const price = round(Number(pricePerKg));

  let message = '';
  if (!isText(name, 40)) {
    message = 'Please enter a name, up to 40 characters';
  } else if (!isText(description, 300)) {
    message = 'Please enter a description, up to 300 characters';
  } else if (!isPhoto(image) && (!image || image !== req.category?.image)) {
    message = 'Please add a photo';
  } else if (!(price >= 1 && price <= 10000)) {
    message = 'Please enter a price from ৳1 to ৳10,000';
  } else if (
    !Array.isArray(examples) ||
    examples.length > 12 ||
    !examples.every((example) => isText(example, 40))
  ) {
    message = 'Please enter up to 12 examples, each up to 40 characters';
  }
  if (message) {
    return res.status(400).send({ message });
  }

  const sameName = await Category.exists({
    _id: { $ne: req.category?._id },
    name: new RegExp(`^${escapeRegex(name.trim())}$`, 'i'),
  });
  if (sameName) {
    return res.status(400).send({ message: `There is already a category called ${name.trim()}` });
  }

  req.fields = {
    name: name.trim(),
    description: description.trim(),
    image,
    examples: examples.map((example) => example.trim()),
    pricePerKg: price,
    isActive: isActive !== false,
  };
  next();
};

router.post('/', checkCategory, async (req, res) => {
  const category = await Category.create(req.fields);
  res.status(201).send(category);
});

router.get('/:id', loadCategory, async (req, res) => {
  const requests = await Request.countDocuments({ 'items.categoryId': req.category._id });
  res.send({ ...req.category.toObject(), requests });
});

// Old requests keep their own name and price, so they do not change here
router.patch('/:id', loadCategory, checkCategory, async (req, res) => {
  req.category.set(req.fields);
  await req.category.save();
  res.send(req.category);
});

router.delete('/:id', loadCategory, async (req, res) => {
  if (await Request.exists({ 'items.categoryId': req.category._id })) {
    return res.status(400).send({
      message: 'This category is used in requests. You can turn it off instead.',
    });
  }
  await req.category.deleteOne();
  res.send({ message: 'Category deleted' });
});

export default router;
