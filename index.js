import 'dotenv/config';
import { attachDatabasePool } from '@vercel/functions';
import cors from 'cors';
import express from 'express';
import mongoose from 'mongoose';
import { stripeWebhook } from './lib/payments.js';
import adminRoutes from './routes/admin.js';
import adminAreaRoutes from './routes/admin-areas.js';
import adminCategoryRoutes from './routes/admin-categories.js';
import adminCenterRoutes from './routes/admin-centers.js';
import adminOperatorRoutes from './routes/admin-operators.js';
import adminRequestRoutes from './routes/admin-requests.js';
import areaRoutes from './routes/areas.js';
import assistantRoutes from './routes/assistant.js';
import categoryRoutes from './routes/categories.js';
import notificationRoutes from './routes/notifications.js';
import operatorRoutes from './routes/operator.js';
import paymentRoutes from './routes/payments.js';
import requestRoutes from './routes/requests.js';
import userRoutes from './routes/users.js';

const app = express();
const PORT = process.env.PORT || 8110;

// Vercel sits in front of the server, this gives us the real IP of the visitor
app.set('trust proxy', 1);

mongoose.connection.once('connected', () => {
  console.log('Connected to MongoDB');
  // On Vercel this closes idle connections before the function sleeps
  attachDatabasePool(mongoose.connection.getClient());
});

app.use(cors({ origin: process.env.CLIENT_URL }));

// Connects on the first request, and again if the connection was lost.
// When it is already connected, this does nothing
app.use(async (req, res, next) => {
  await mongoose.connect(process.env.MONGODB_URI, {
    dbName: 'kerb',
    serverSelectionTimeoutMS: 10000,
  });
  next();
});

// Stripe signs the raw body, so this route comes before express.json()
app.post('/payments/webhook', express.raw({ type: 'application/json' }), stripeWebhook);
app.use(express.json());

app.get('/', (req, res) => {
  res.send({ message: 'Kerb server is running' });
});

app.use('/categories', categoryRoutes);
app.use('/areas', areaRoutes);
app.use('/assistant', assistantRoutes);
app.use('/users', userRoutes);
app.use('/requests', requestRoutes);
app.use('/payments', paymentRoutes);
app.use('/notifications', notificationRoutes);
app.use('/operator', operatorRoutes);
app.use('/admin', adminRoutes);
app.use('/admin/areas', adminAreaRoutes);
app.use('/admin/categories', adminCategoryRoutes);
app.use('/admin/operators', adminOperatorRoutes);
app.use('/admin/recycling-centers', adminCenterRoutes);
app.use('/admin/requests', adminRequestRoutes);

app.use((req, res) => {
  res.status(404).send({ message: 'Route not found' });
});

// Express 5 sends errors from async routes here
app.use((error, req, res, next) => {
  // Two people changed the same request at once
  if (error.name === 'VersionError') {
    return res
      .status(409)
      .send({ message: 'This request was just changed. Please reload the page.' });
  }
  console.error(error);
  res.status(error.status ?? 500).send({ message: 'Something went wrong' });
});

// Vercel starts the server on its own
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Kerb server is running on port ${PORT}`);
  });
}

export default app;
