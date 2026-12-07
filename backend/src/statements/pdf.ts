// Project: Via Nostra
// File: backend/src/statements/pdf.ts
// Purpose: Draws an owner's monthly statement as a PDF: the business name and address,
//          the month and the owner, the balance at the start and end of the month with
//          what moved in between, each rental earned with the commission Via Nostra kept,
//          and the month's payouts with their M-Pesa codes.

import PDFDocument from 'pdfkit';
import { config } from '../config.js';
import { formatMoney } from '../receipts/data.js';
import type { MonthlyStatement } from './monthly.js';

type Doc = InstanceType<typeof PDFDocument>;

const GREY = '#5b6b82';

function row(doc: Doc, left: string, right: string, bold = false): void {
  const y = doc.y;
  doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).fillColor('#000000');
  doc.text(left, 50, y, { width: 360 });
  const afterLeft = doc.y;
  doc.text(right, 410, y, { width: 135, align: 'right' });
  doc.y = Math.max(afterLeft, doc.y) + 3;
  doc.x = 50;
}

function rule(doc: Doc): void {
  doc.moveTo(50, doc.y).lineTo(545, doc.y).lineWidth(0.5).strokeColor('#d9e0ea').stroke();
  doc.moveDown(0.5);
}

function heading(doc: Doc, text: string): void {
  doc.moveDown(0.6);
  doc.font('Helvetica-Bold').fontSize(12).fillColor('#000000').text(text, 50);
  doc.moveDown(0.3);
}

export function renderStatementPdf(statement: MonthlyStatement): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const monthName = new Date(`${statement.month}-01T00:00:00Z`).toLocaleDateString('en-GB', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
    const doc = new PDFDocument({
      size: 'A4',
      margin: 50,
      info: { Title: `Statement ${monthName}`, Author: config.businessName },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const money = (minor: number) => formatMoney(minor, statement.currency);

    doc.font('Helvetica-Bold').fontSize(20).fillColor('#1f6feb').text(config.businessName, 50, 50);
    doc.font('Helvetica').fontSize(10).fillColor(GREY).text(config.businessAddress);
    if (config.businessKraPin) {
      doc.text(`KRA PIN: ${config.businessKraPin}`);
    }
    doc.moveDown(1);

    doc.font('Helvetica-Bold').fontSize(16).fillColor('#000000').text(`Statement for ${monthName}`);
    doc.font('Helvetica').fontSize(10).fillColor(GREY).text(`${statement.ownerName}  |  ${statement.currency}`);
    doc.moveDown(0.5);

    heading(doc, 'Your balance');
    rule(doc);
    row(doc, 'Balance at the start of the month', money(statement.openingMinor));
    row(doc, 'Earned from rentals', money(statement.earnedMinor));
    row(doc, 'Set aside for payouts', `-${money(statement.requestedMinor)}`);
    row(doc, 'Returned from rejected payouts', money(statement.returnedMinor));
    rule(doc);
    row(doc, 'Balance at the end of the month', money(statement.closingMinor), true);

    heading(doc, 'Rentals you earned from');
    if (statement.bookings.length === 0) {
      doc.font('Helvetica').fontSize(10).fillColor(GREY).text('None this month.', 50);
    } else {
      rule(doc);
      for (const booking of statement.bookings) {
        row(doc, `${booking.car}, ${booking.startDate} to ${booking.endDate}`, money(booking.earnedMinor));
        doc.font('Helvetica').fontSize(8).fillColor(GREY).text(`Via Nostra commission kept: ${money(booking.commissionMinor)}`, 60);
        doc.moveDown(0.2);
      }
    }

    heading(doc, 'Payouts');
    if (statement.payouts.length === 0) {
      doc.font('Helvetica').fontSize(10).fillColor(GREY).text('None this month.', 50);
    } else {
      rule(doc);
      for (const payout of statement.payouts) {
        const day = payout.requestedAt.toLocaleDateString('en-GB', { timeZone: 'Africa/Nairobi' });
        const detail = payout.code ? `${payout.status}, M-Pesa code ${payout.code}` : payout.status;
        row(doc, `${day}, ${payout.destination} (${detail})`, money(payout.amountMinor));
      }
    }

    doc.moveDown(1);
    doc.font('Helvetica').fontSize(8).fillColor(GREY);
    doc.text('This is a statement of your Via Nostra balance. It is not a tax invoice.', 50, doc.y, { width: 495 });
    doc.text(`Prepared ${statement.generatedAt.toLocaleDateString('en-GB', { timeZone: 'Africa/Nairobi' })}.`, 50);

    doc.end();
  });
}

// File: backend/src/statements/pdf.ts
// END OF FILE