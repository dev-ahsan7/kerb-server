export const REQUEST_STATUSES = [
  'REQUESTED',
  'APPROVED',
  'REJECTED',
  'SCHEDULED',
  'COLLECTED',
  'AWAITING_PAYMENT',
  'PAID',
  'COMPLETED',
  'CANCELLED',
];

// What a request shows
export const PAYMENT_STATUSES = ['UNPAID', 'PENDING', 'PAID', 'FAILED'];

// One try to pay on Stripe
export const TRANSACTION_STATUSES = ['PENDING', 'PAID', 'FAILED', 'CANCELLED'];

export const CURRENCY = 'bdt';

// Every pickup costs at least this much, because Stripe
// does not take payments under 50 US cents (a bit more than ৳60)
export const MIN_FEE = 65;

// The waste has not been picked up yet
export const BEFORE_COLLECTION = ['REQUESTED', 'APPROVED', 'SCHEDULED'];

// Nothing more to do for these
export const FINISHED = ['COMPLETED', 'REJECTED', 'CANCELLED'];

// The operator has to do something for these
export const OPERATOR_TODO = ['APPROVED', 'SCHEDULED', 'COLLECTED', 'PAID'];

export const TIME_SLOTS = [
  '8:00 AM - 11:00 AM',
  '11:00 AM - 2:00 PM',
  '2:00 PM - 5:00 PM',
];

// Pickups can be booked from tomorrow up to four weeks ahead
export const MAX_DAYS_AHEAD = 28;

// Requests on one page of a list
export const PAGE_SIZE = 10;

// Kilos of one waste type in one pickup
export const MAX_WEIGHT = 1000;
