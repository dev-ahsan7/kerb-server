// Adds the first waste categories: npm run seed
// Categories that already exist are not changed
import 'dotenv/config';
import mongoose from 'mongoose';
import Category from '../models/Category.js';

const photo = (id) => `https://images.unsplash.com/photo-${id}?w=1200&q=75&fit=crop&fm=jpg`;

const categories = [
  {
    name: 'Plastic',
    description:
      'Bottles, containers and packaging. We sort plastic by type, then it is washed, shredded and melted into pellets for new products.',
    image: photo('1571727153934-b9e0059b7ab2'),
    examples: ['Water bottles', 'Food containers', 'Shampoo bottles', 'Plastic bags', 'Buckets'],
    pricePerKg: 25,
  },
  {
    name: 'Paper & Cardboard',
    description:
      'Clean and dry paper from homes, shops and offices. It is turned into pulp and made into new paper and boxes.',
    image: photo('1507560461415-997cd00bfd45'),
    examples: ['Newspapers', 'Cartons', 'Office paper', 'Books', 'Magazines'],
    pricePerKg: 18,
  },
  {
    name: 'Glass',
    description:
      'Bottles and jars in any colour. Glass is crushed and melted, and it can be recycled again and again without losing quality.',
    image: photo('1481761289552-381112059e05'),
    examples: ['Drink bottles', 'Jam jars', 'Sauce bottles', 'Glass containers'],
    pricePerKg: 15,
  },
  {
    name: 'Metal',
    description:
      'Cans, foil and household scrap. Metal is separated with magnets, melted and shaped into new material.',
    image: photo('1561503412-852800622772'),
    examples: ['Drink cans', 'Food tins', 'Old pans', 'Wires', 'Iron scrap'],
    pricePerKg: 40,
  },
  {
    name: 'E-waste',
    description:
      'Broken and old electronics. Useful parts and metals are recovered, and harmful parts are kept away from landfill.',
    image: photo('1759500657339-6e11b99a8882'),
    examples: ['Phones', 'Chargers', 'Keyboards', 'Circuit boards', 'Small appliances'],
    pricePerKg: 65,
  },
  {
    name: 'Organic',
    description:
      'Kitchen and garden waste. It is composted into natural fertiliser for farms and gardens.',
    image: photo('1614272527834-e95f090a34c5'),
    examples: ['Fruit peels', 'Vegetable scraps', 'Tea leaves', 'Egg shells', 'Dry leaves'],
    pricePerKg: 12,
  },
];

await mongoose.connect(process.env.MONGODB_URI, { dbName: 'kerb' });

let added = 0;
for (const category of categories) {
  const exists = await Category.exists({ name: category.name });
  if (!exists) {
    await Category.create(category);
    added += 1;
  }
}

console.log(`${added} categories added`);
await mongoose.disconnect();
