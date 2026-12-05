// Project: Via Nostra
// File: backend/src/receipts/routes.ts
// Purpose: The web addresses for receipts: a renter's payment receipt and an owner's
//          earnings statement for a booking, each as data (for the app) or as a PDF to
//          download. People only ever get their own, and only once the document exists
//          (a payment was made, or the renter confirmed receiving the car).

import type { FastifyInstance } from 'fastify';
import { currentAccount, requireUser } from '../auth/guards.js';
import { idParamSchema, sendError, sendValidationError } from '../http.js';
import { getReceipt } from './data.js';
import type { ReceiptKind } from './data.js';
import { renderReceiptPdf } from './pdf.js';

const NOT_READY: Record<ReceiptKind, string> = {
  payment: 'Your receipt is available once the booking is paid',
  owner_statement: 'Your statement is available once the renter confirms they received the car',
};

export async function receiptRoutes(app: FastifyInstance): Promise<void> {
  function register(path: string, kind: ReceiptKind, pdf: boolean): void {
    app.get(
      path,
      { preHandler: requireUser, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
      async (request, reply) => {
        const params = idParamSchema.safeParse(request.params);
        if (!params.success) {
          return sendValidationError(reply, params.error);
        }
        const outcome = await getReceipt(params.data.id, currentAccount(request).id, kind);
        if (!outcome.ok) {
          return outcome.reason === 'not_found'
            ? sendError(reply, 404, 'Not Found', 'Booking not found')
            : sendError(reply, 409, 'Conflict', NOT_READY[kind]);
        }
        if (!pdf) {
          return { receipt: outcome.receipt };
        }
        const buffer = await renderReceiptPdf(outcome.receipt);
        return reply
          .header('Content-Type', 'application/pdf')
          .header('Content-Disposition', `attachment; filename="via-nostra-${outcome.receipt.number}.pdf"`)
          .header('Cache-Control', 'private, no-store')
          .header('X-Content-Type-Options', 'nosniff')
          .send(buffer);
      },
    );
  }

  register('/bookings/:id/receipt', 'payment', false);
  register('/bookings/:id/receipt.pdf', 'payment', true);
  register('/bookings/:id/owner-statement', 'owner_statement', false);
  register('/bookings/:id/owner-statement.pdf', 'owner_statement', true);
}

// File: backend/src/receipts/routes.ts
// END OF FILE