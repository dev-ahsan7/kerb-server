import mongoose from 'mongoose';

const areaSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

// Two cities can have an area with the same name
areaSchema.index({ name: 1, city: 1 }, { unique: true });

export default mongoose.model('Area', areaSchema);
