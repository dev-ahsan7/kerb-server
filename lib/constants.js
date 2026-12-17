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

export const PAYMENT_STATUSES = ['UNPAID', 'PENDING', 'PAID', 'FAILED'];

// The waste has not been picked up yet
export const BEFORE_COLLECTION = ['REQUESTED', 'APPROVED', 'SCHEDULED'];
