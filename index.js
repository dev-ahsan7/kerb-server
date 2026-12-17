import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import mongoose from 'mongoose';

const app = express();
const PORT = process.env.PORT || 8110;

await mongoose.connect(process.env.MONGODB_URI, { dbName: 'kerb' });
console.log('Connected to MongoDB');

app.use(cors({ origin: process.env.CLIENT_URL }));
app.use(express.json());

app.get('/', (req, res) => {
  res.send({ message: 'Kerb server is running' });
});

app.use((req, res) => {
  res.status(404).send({ message: 'Route not found' });
});

app.listen(PORT, () => {
  console.log(`Kerb server is running on port ${PORT}`);
});
