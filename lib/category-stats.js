import Request from '../models/Request.js';
import { round } from './helpers.js';

// Kilos of every waste type, with the photo of the category.
// The filter is empty for the admin, or { operatorId } for one operator
export const getCategoryStats = async (filter) => {
  const categories = await Request.aggregate([
    { $match: filter },
    { $unwind: '$items' },
    { $match: { 'items.actualWeight': { $gt: 0 } } },
    {
      $group: {
        _id: '$items.categoryId',
        name: { $last: '$items.name' },
        weight: { $sum: '$items.actualWeight' },
      },
    },
    {
      $lookup: {
        from: 'categories',
        localField: '_id',
        foreignField: '_id',
        as: 'category',
      },
    },
    { $sort: { weight: -1 } },
  ]);

  return categories.map((item) => ({
    _id: item._id,
    name: item.category[0]?.name ?? item.name,
    image: item.category[0]?.image,
    weight: round(item.weight),
  }));
};
