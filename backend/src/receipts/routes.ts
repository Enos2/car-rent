// Project: Via Nostra
// File: backend/src/receipts/routes.ts
// Purpose: The web addresses for receipts and statements: a renter's payment receipt and
//          an owner's earnings statement for a booking (as data for the app, or as a PDF
//          to download), and an owner's monthly statement of their balance. People only
//          ever get their own, and only once the document exists.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentAccount, requireUser } from '../auth/guards.js';
import { idParamSchema, sendError, sendValidationError } from '../http.js';
import { MONTH_PATTERN, currentMonth, getMonthlyStatement } from '../statements/monthly.js';
import { renderStatementPdf } from '../statements/pdf.js';
import { getReceipt } from './data.js';
import type { ReceiptKind } from './data.js';
import { renderReceiptPdf } from './pdf.js';

const NOT_READY: Record<ReceiptKind, string> = {
  payment: 'Your receipt is available once the booking is paid',
  owner_statement: 'Your statement is available once the renter confirms they received the car',
};

const statementQuery = z.object({
  month: z
    .string()
    .regex(MONTH_PATTERN, 'must look like 2026-12')
    .refine((month) => month <= currentMonth(), 'cannot be in the future'),
  currency: z.string().trim().length(3).toUpperCase().default('KES'),
});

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

  // The owner's monthly statement, as data or as a PDF.
  function registerMonthly(path: string, pdf: boolean): void {
    app.get(
      path,
      { preHandler: requireUser, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
      async (request, reply) => {
        const account = currentAccount(request);
        if (!account.roles.includes('owner')) {
          return sendError(reply, 403, 'Forbidden', 'Only owner accounts have statements');
        }
        const query = statementQuery.safeParse(request.query);
        if (!query.success) {
          return sendValidationError(reply, query.error);
        }
        const statement = await getMonthlyStatement(account.id, query.data.month, query.data.currency);
        if (!pdf) {
          return { statement };
        }
        const buffer = await renderStatementPdf(statement);
        return reply
          .header('Content-Type', 'application/pdf')
          .header(
            'Content-Disposition',
            `attachment; filename="via-nostra-statement-${query.data.month}-${query.data.currency}.pdf"`,
          )
          .header('Cache-Control', 'private, no-store')
          .header('X-Content-Type-Options', 'nosniff')
          .send(buffer);
      },
    );
  }

  registerMonthly('/payouts/statement', false);
  registerMonthly('/payouts/statement.pdf', true);
}

// File: backend/src/receipts/routes.ts
// END OF FILE