import { MIN_FEE } from './constants.js';

export const isText = (value, max) =>
  typeof value === 'string' && value.trim() !== '' && value.trim().length <= max;

// Optional text: empty is fine, but it can't be too long
export const cleanText = (value, max) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

// So a search for "1.5" does not treat the dot as "any letter"
export const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const isEmail = (value) =>
  typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export const isPhone = (value) =>
  typeof value === 'string' && /^\+?[0-9][0-9\s-]{6,16}$/.test(value.trim());

// Photos are uploaded to ImgBB, so links to other sites are not accepted
export const isPhoto = (value) =>
  typeof value === 'string' && value.startsWith('https://i.ibb.co/') && value.length < 300;

// Keeps two decimals, so 0.1 + 0.2 does not become 0.30000000000000004
export const round = (number) => Math.round(number * 100) / 100;

// Weight x price per kg of every waste type. Use 'estimatedWeight' or 'actualWeight'
export const getFee = (items, weightField) => {
  const sum = items.reduce((total, item) => total + item[weightField] * item.pricePerKg, 0);
  return Math.max(round(sum), MIN_FEE);
};

// The date in Bangladesh as YYYY-MM-DD, getDate(1) is tomorrow
export const getDate = (daysAhead = 0, from = new Date()) => {
  const date = new Date(from.getTime() + daysAhead * 24 * 60 * 60 * 1000);
  return date.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
};

// For example ['2026-11', '2026-12'], the last one is this month
export const getLastMonths = (count) => {
  const [year, month] = getDate().split('-').map(Number);
  return Array.from({ length: count }, (_, index) =>
    new Date(Date.UTC(year, month - count + index)).toISOString().slice(0, 7),
  );
};

export const isDate = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().startsWith(value);

// Every status change is kept with its time, for the timeline
export const setStatus = (request, status) => {
  request.status = status;
  request.history.push({ status, at: new Date() });
};

// 20 December, the date looks like 2026-12-20
export const formatDay = (date) =>
  new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });

// ৳250 or ৳287.60
export const formatPrice = (amount) =>
  `৳${amount.toLocaleString('en-US', {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  })}`;
