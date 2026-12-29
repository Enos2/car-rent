// Project: Via Nostra
// File: backend/src/scripts/check-mpesa.ts
// Purpose: Checks the M-Pesa sandbox settings in backend/.env step by step: that Safaricom
//          can reach this API for its answer, and that it accepts the keys and a request
//          for KES 1. Run: npx tsx src/scripts/check-mpesa.ts <sandbox test phone>
//          It refuses to run against the real M-Pesa, so it cannot take real money.

import { config } from '../config.js';
import { mpesaProvider } from '../payments/mpesa.js';

async function main(): Promise<void> {
  const phone = process.argv[2];
  if (config.paymentProvider !== 'mpesa') {
    throw new Error('Set PAYMENT_PROVIDER=mpesa in backend/.env first.');
  }
  if (config.mpesaEnv !== 'sandbox') {
    throw new Error('MPESA_ENV is not "sandbox". This check never touches real money.');
  }
  if (!phone) {
    throw new Error('Give the sandbox test phone number, for example: npx tsx src/scripts/check-mpesa.ts 2547XXXXXXXX');
  }

  console.log('1. Checking that the callback address reaches this API...');
  const health = await fetch(`${config.mpesaCallbackBaseUrl}/api/v1/health`, {
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!health?.ok) {
    throw new Error('It does not. Start the backend and your tunnel, and check MPESA_CALLBACK_BASE_URL.');
  }
  console.log('   It does.');

  console.log('2. Asking Safaricom to send a KES 1 request...');
  const charge = await mpesaProvider.startCharge?.({ bookingId: 'check', attemptId: 'check', amountMinor: 100, currency: 'KES', phone });
  console.log(`   Accepted. Reference: ${charge?.reference}`);
  console.log('\nYour keys, shortcode and passkey work. Now book a car in the app and pay, to check');
  console.log('that the answer arrives and the booking becomes confirmed.');
}

main().catch((error: unknown) => {
  console.error(`\nStopped: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});

// File: backend/src/scripts/check-mpesa.ts
// END OF FILE