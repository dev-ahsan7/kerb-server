import express from 'express';
import Area from '../models/Area.js';

const router = express.Router();

// Only active areas are public
router.get('/', async (req, res) => {
  const areas = await Area.find({ isActive: true }).sort({ createdAt: 1 });
  res.send(areas);
});

export default router;
