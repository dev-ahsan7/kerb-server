// Creates the first admin: npm run create-admin
// Uses ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD from .env
import 'dotenv/config';
import { hashPassword } from 'better-auth/crypto';
import mongoose from 'mongoose';

const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;

const createAdmin = async () => {
  const users = mongoose.connection.collection('user');
  const accounts = mongoose.connection.collection('account');
  const email = ADMIN_EMAIL.trim().toLowerCase();

  if (await users.findOne({ role: 'admin' })) {
    return console.log('There is already an admin, nothing was changed');
  }
  if (await users.findOne({ email })) {
    return console.log('Another user has this email, please use a different one');
  }

  const now = new Date();
  const password = await hashPassword(ADMIN_PASSWORD);

  // The same two documents Better Auth creates at sign up
  const { insertedId } = await users.insertOne({
    name: ADMIN_NAME || 'Admin',
    email,
    emailVerified: true,
    role: 'admin',
    isActive: true,
    createdAt: now,
    updatedAt: now,
  });
  await accounts.insertOne({
    accountId: insertedId.toString(),
    providerId: 'credential',
    userId: insertedId,
    password,
    createdAt: now,
    updatedAt: now,
  });
  console.log(`Admin created: ${email}`);
};

if (!ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 8) {
  console.log('Add ADMIN_EMAIL and ADMIN_PASSWORD (8 or more characters) to .env first');
} else {
  await mongoose.connect(process.env.MONGODB_URI, { dbName: 'kerb' });
  await createAdmin();
  await mongoose.disconnect();
}
