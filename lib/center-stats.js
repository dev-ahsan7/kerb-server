import Request from '../models/Request.js';
import { round } from './helpers.js';

// How much waste every recycling center got, and how much of it was recycled
export const getCenterStats = async () => {
  const centers = await Request.aggregate([
    { $unwind: '$items' },
    { $match: { 'items.recyclingCenterId': { $ne: null }, 'items.processingStatus': 'PROCESSED' } },
    {
      $group: {
        _id: '$items.recyclingCenterId',
        name: { $last: '$items.recyclingCenterName' },
        received: { $sum: '$items.actualWeight' },
        recycled: { $sum: '$items.recyclableWeight' },
        notRecycled: { $sum: '$items.nonRecyclableWeight' },
      },
    },
    {
      $lookup: {
        from: 'recyclingcenters',
        localField: '_id',
        foreignField: '_id',
        as: 'center',
      },
    },
    { $match: { received: { $gt: 0 } } },
    { $sort: { received: -1 } },
  ]);

  return centers.map((item) => ({
    _id: item._id,
    name: item.center[0]?.name ?? item.name,
    received: round(item.received),
    recycled: round(item.recycled),
    notRecycled: round(item.notRecycled),
  }));
};
