<!--
Project: Via Nostra
File: docs/MPESA.md
Purpose: How M-Pesa works in Via Nostra: what is automatic, what finance staff do by hand,
         how to try it with Safaricom's test system, how to go live, and the Kenyan
         matters to ask a professional about before real money moves.
-->

# M-Pesa in Via Nostra

## What is automatic, and what is not

| Step | How it works |
|---|---|
| A renter pays | **Automatic.** The renter enters their phone number and gets an M-Pesa prompt (STK push). Safaricom tells the API the result. If that message is lost, the API asks Safaricom itself every 30 seconds and settles the payment. |
| A renter is refunded (cancelled booking, returned deposit) | **By hand.** The books record the refund. It appears on the staff page **Refunds to send**, with the renter's name, phone and amount. Finance staff send the money from the M-Pesa app, type the M-Pesa code, and press "I sent it". The renter is told, and the audit log records who did it. |
| An owner is paid out | **By hand.** Finance staff pay the owner's M-Pesa number, then press "mark as paid" on the **Payouts** page. |

Automatic refunds and payouts need extra approval from Safaricom (the Reversal and B2C APIs) and
should be built after Via Nostra has handled real payments for a while.

## Rules that come from M-Pesa

- Only **Kenyan shillings (KES)** can be paid by M-Pesa, and only **whole shillings**. A car priced
  with cents, or in another currency, cannot be paid for. The app and the car form should use KES and
  whole numbers.
- A payment prompt works only for a Kenyan mobile number (`07..`, `01..`, `+254..`).

## Trying it with Safaricom's test system (sandbox)

1. Make a free account at **developer.safaricom.co.ke** and create an app with **Lipa na M-Pesa
   Sandbox** switched on. Copy its **Consumer Key** and **Consumer Secret**.
2. On Daraja's **Lipa na M-Pesa Online** test page, copy the test **Shortcode** and **Passkey**, and
   use the test phone number it gives you. Never use a real customer's phone in the sandbox.
3. Safaricom must reach your computer, which is not on the internet. Start a tunnel that gives it a
   public https address, for example `cloudflared tunnel --url http://localhost:3001` (free), and
   copy the address it prints.
4. Put the settings in `backend/.env` (the names are in `.env.example`): `PAYMENT_PROVIDER=mpesa`,
   `MPESA_ENV=sandbox`, the key, secret, shortcode and passkey, `MPESA_CALLBACK_BASE_URL` (the tunnel
   address), and `MPESA_CALLBACK_SECRET` (a new random value of 24 or more characters).
5. Restart the backend. Book a car priced in **KES, in whole shillings**, press Pay, enter the
   sandbox phone number, and approve the prompt in Daraja's simulator.

## Going live

1. Apply to Safaricom for **Go Live** on Daraja, with your **Paybill or Till number**.
2. Use your production **consumer key, secret, shortcode and passkey**, and set `MPESA_ENV=production`.
3. `MPESA_CALLBACK_BASE_URL` must be your real https address. Ask Safaricom for their current list of
   callback IP addresses and allow only those at your host or firewall, as a second lock next to the
   secret address.
4. Test with small real amounts first, including a cancelled prompt, a wrong PIN, and a refund from
   start to finish (cancel a paid booking, then send the refund from the **Refunds to send** page).
5. Never reuse the sandbox callback secret. Make a new one for production.
6. Put your KRA PIN and address in `BUSINESS_KRA_PIN` and `BUSINESS_ADDRESS`, so they appear on receipts.

## Kenyan matters to ask a professional about before launch

This is a list of questions, not advice. Ask a Kenyan lawyer and an accountant.

- **Data protection.** The Data Protection Act, 2019 requires businesses that handle personal data
  (here, ID documents and phone numbers) to register with the Office of the Data Protection
  Commissioner. Ask whether and how Via Nostra must register.
- **Tax.** Ask about VAT on Via Nostra's commission, income tax on owners' earnings, and whether you
  must issue **KRA eTIMS** tax invoices. The earnings statement in the app is **not** a tax invoice.
- **Holding customers' money.** Via Nostra holds rental money until the car is received. Ask whether
  that needs a licence or a special account (payment-service rules from the Central Bank of Kenya),
  and how to keep customers' money separate from your own.
- **Insurance** for cars in your hubs' care, and what the rental terms say about accidents.

<!--
File: docs/MPESA.md
END OF FILE
-->