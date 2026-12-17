import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import mongoose from 'mongoose';
import areaRoutes from './routes/areas.js';
import categoryRoutes from './routes/categories.js';
import requestRoutes from './routes/requests.js';
import userRoutes from './routes/users.js';

const app = express();
const PORT = process.env.PORT || 8110;

await mongoose.connect(process.env.MONGODB_URI, { dbName: 'kerb' });
console.log('Connected to MongoDB');

app.use(cors({ origin: process.env.CLIENT_URL }));
app.use(express.json());

app.get('/', (req, res) => {
  res.send({ message: 'Kerb server is running' });
});

app.use('/categories', categoryRoutes);
app.use('/areas', areaRoutes);
app.use('/users', userRoutes);
app.use('/requests', requestRoutes);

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

app.listen(PORT, () => {
  console.log(`Kerb server is running on port ${PORT}`);
});
