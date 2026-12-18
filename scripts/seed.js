// Adds the first waste categories, service areas and recycling centers: npm run seed
// The ones that already exist are not changed
import 'dotenv/config';
import mongoose from 'mongoose';
import Area from '../models/Area.js';
import Category from '../models/Category.js';
import RecyclingCenter from '../models/RecyclingCenter.js';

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

const areas = [
  {
    name: 'Dhanmondi',
    city: 'Dhaka',
    description: 'Road 1 to 32, including Satmasjid Road and Lake side.',
  },
  { name: 'Gulshan', city: 'Dhaka', description: 'Gulshan 1, Gulshan 2 and the avenue offices.' },
  { name: 'Mirpur', city: 'Dhaka', description: 'Section 1, 2, 6, 10, 11 and 12.' },
  { name: 'Uttara', city: 'Dhaka', description: 'Sector 1 to 14, homes and shops.' },
  {
    name: 'Mohammadpur',
    city: 'Dhaka',
    description: 'Town Hall, Shyamoli and the housing societies.',
  },
  { name: 'Sonadanga', city: 'Khulna', description: 'Residential area phase 1 and 2.' },
  { name: 'Khalishpur', city: 'Khulna', description: 'Housing estate and the nearby market.' },
  {
    name: 'Agrabad',
    city: 'Chattogram',
    description: 'Commercial area and CDA residential area.',
  },
];

const centers = [
  { name: 'Matuail Recovery Center', address: 'Matuail, Jatrabari, Dhaka' },
  { name: 'Green Delta Recyclers', address: 'BSCIC Industrial Area, Tongi, Gazipur' },
  { name: 'Rupsha Material Works', address: 'Rupsha Industrial Area, Khulna' },
];

await mongoose.connect(process.env.MONGODB_URI, { dbName: 'kerb' });

let addedCategories = 0;
for (const category of categories) {
  const exists = await Category.exists({ name: category.name });
  if (!exists) {
    await Category.create(category);
    addedCategories += 1;
  }
}

let addedAreas = 0;
for (const area of areas) {
  const exists = await Area.exists({ name: area.name, city: area.city });
  if (!exists) {
    await Area.create(area);
    addedAreas += 1;
  }
}

let addedCenters = 0;
for (const center of centers) {
  const exists = await RecyclingCenter.exists({ name: center.name });
  if (!exists) {
    await RecyclingCenter.create(center);
    addedCenters += 1;
  }
}

console.log(`Added: ${addedCategories} categories, ${addedAreas} areas, ${addedCenters} centers`);
await mongoose.disconnect();
