// Project: Via Nostra
// File: backend/src/payments/errors.ts
// Purpose: An error for a payment that cannot start because of something the renter can
//          fix (a wrong phone number, a car not priced in whole shillings), as opposed
//          to the payment service being down. The API shows its message to the renter.

export class PaymentInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PaymentInputError';
  }
}

// File: backend/src/payments/errors.ts
// END OF FILE