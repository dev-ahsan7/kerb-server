import express from 'express';
import { verifyToken } from '../middleware/auth.js';

const router = express.Router();

// The logged in user
router.get('/me', verifyToken, (req, res) => {
  res.send(req.user);
});

export default router;
