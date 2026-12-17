import { createRemoteJWKSet, jwtVerify } from 'jose';
import mongoose from 'mongoose';
import User from '../models/User.js';

const CLIENT_URL = process.env.CLIENT_URL;

// Public keys of the client's Better Auth, used to check the tokens
const JWKS = createRemoteJWKSet(new URL(`${CLIENT_URL}/api/auth/jwks`));

export const verifyToken = async (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) {
    return res.status(401).send({ message: 'Please log in first' });
  }

  let userId;
  try {
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: CLIENT_URL,
      audience: CLIENT_URL,
    });
    userId = payload.sub;
  } catch {
    return res.status(401).send({ message: 'Invalid or expired token' });
  }

  // Load the user every time, so a changed role or deactivated account counts right away
  const user = mongoose.isValidObjectId(userId) ? await User.findById(userId) : null;
  if (!user) {
    return res.status(401).send({ message: 'User not found' });
  }
  if (user.isActive === false) {
    return res.status(403).send({ message: 'Your account has been deactivated' });
  }

  req.user = user;
  next();
};

// Use after verifyToken, for example verifyRole('admin')
export const verifyRole = (role) => (req, res, next) => {
  if (req.user.role !== role) {
    return res.status(403).send({ message: 'You do not have access to this' });
  }
  next();
};
