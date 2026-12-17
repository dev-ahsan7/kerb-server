import mongoose from 'mongoose';

// Better Auth on the client creates the "user" collection.
// This model lets the server use the same users.
const userSchema = new mongoose.Schema(
  {
    name: String,
    email: String,
    emailVerified: Boolean,
    image: String,
    phone: String,
    role: String,
    isActive: Boolean,
    createdAt: Date,
    updatedAt: Date,
  },
  { collection: 'user', versionKey: false },
);

export default mongoose.model('User', userSchema);
