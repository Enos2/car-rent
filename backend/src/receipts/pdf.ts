// Project: Via Nostra
// File: backend/src/receipts/pdf.ts
// Purpose: Draws a receipt or an earnings statement as a one-page PDF: the business name,
//          address and KRA PIN, the number and date, who it is for, the booking, the
//          amounts, how it was paid, and the notes. Test payments are clearly marked.

import PDFDocument from 'pdfkit';
import { config } from '../config.js';
import { formatMoney } from './data.js';
import type { Receipt } from './data.js';

type Doc = InstanceType<typeof PDFDocument>;

const TITLES = { payment: 'Payment receipt', owner_statement: 'Earnings statement' } as const;
const GREY = '#5b6b82';

function row(doc: Doc, left: string, right: string, bold = false): void {
  const y = doc.y;
  doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(11).fillColor('#000000');
  doc.text(left, 50, y, { width: 340 });
  const afterLeft = doc.y;
  doc.text(right, 400, y, { width: 145, align: 'right' });
  doc.y = Math.max(afterLeft, doc.y) + 4;
  doc.x = 50;
}

function rule(doc: Doc): void {
  doc.moveTo(50, doc.y).lineTo(545, doc.y).lineWidth(0.5).strokeColor('#d9e0ea').stroke();
  doc.moveDown(0.5);
}

export function renderReceiptPdf(receipt: Receipt): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 50,
      info: { Title: `${TITLES[receipt.kind]} ${receipt.number}`, Author: config.businessName },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const issued = receipt.issuedAt.toLocaleDateString('en-GB', { timeZone: 'Africa/Nairobi' });

    doc.font('Helvetica-Bold').fontSize(20).fillColor('#1f6feb').text(config.businessName, 50, 50);
    doc.font('Helvetica').fontSize(10).fillColor(GREY).text(config.businessAddress);
    if (config.businessKraPin) {
      doc.text(`KRA PIN: ${config.businessKraPin}`);
    }
    doc.moveDown(1.2);

    doc.font('Helvetica-Bold').fontSize(16).fillColor('#000000').text(TITLES[receipt.kind]);
    doc.font('Helvetica').fontSize(10).fillColor(GREY).text(`Number ${receipt.number}   |   Issued ${issued}`);
    doc.moveDown(0.8);

    if (receipt.payment?.method.startsWith('Test')) {
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#c0392b').text('TEST PAYMENT - no real money was paid. This is not a real receipt.');
      doc.moveDown(0.6);
    }

    doc.font('Helvetica-Bold').fontSize(11).fillColor('#000000').text(`${receipt.party.label}: ${receipt.party.name}`);
    doc.moveDown(0.6);

    const { booking } = receipt;
    doc.font('Helvetica').fontSize(11).text(`${booking.car} (${booking.plateNumber})`);
    doc.fillColor(GREY).fontSize(10).text(`${booking.startDate} to ${booking.endDate}`);
    doc.text(`Pick-up and return: ${booking.hubName}${booking.hubAddress ? `, ${booking.hubAddress}` : ''}, ${booking.hubCity}`);
    doc.moveDown(0.8);

    rule(doc);
    for (const line of receipt.lines) {
      row(doc, line.label, formatMoney(line.amountMinor, receipt.currency));
    }
    rule(doc);
    row(doc, receipt.totalLabel, formatMoney(receipt.totalMinor, receipt.currency), true);
    doc.moveDown(0.8);

    if (receipt.payment) {
      doc.font('Helvetica').fontSize(10).fillColor('#000000').text(`Paid with: ${receipt.payment.method}`);
      if (receipt.payment.code) {
        doc.text(`Transaction code: ${receipt.payment.code}`);
      }
      doc.moveDown(0.8);
    }

    doc.font('Helvetica').fontSize(9).fillColor(GREY);
    for (const note of receipt.notes) {
      doc.text(note, 50, doc.y, { width: 495 });
    }

    doc.end();
  });
}

// File: backend/src/receipts/pdf.ts
// END OF FILE