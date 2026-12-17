import express from 'express';
import Category from '../models/Category.js';

const router = express.Router();

// Only active categories are public
router.get('/', async (req, res) => {
  const categories = await Category.find({ isActive: true }).sort({ createdAt: 1 });
  res.send(categories);
});

export default router;
