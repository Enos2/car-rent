// Project: Via Nostra
// File: mobile/src/screens/ExtendScreen.tsx
// Purpose: Extending a rental in the app: the renter types a new return date, sees the exact
//          price of the extra days (or why that date cannot be used), then confirms and pays
//          (with an M-Pesa phone number when the site uses M-Pesa). When the rental is already
//          overdue it says so, with what a late day costs, and explains that extending costs
//          the normal daily price for those days instead of a late fee. While a payment is
//          waiting for the phone prompt the screen refreshes by itself, and earlier extensions
//          are listed.

import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { DATE_PATTERN, formatDate, formatMoney } from '../format';
import { colors } from '../theme';
import type { BookingDetail } from '../types';
import { Badge, Button, Card, Heading, Input, Message, Muted, Spinner } from '../ui';

type Quote =
  | { ok: true; oldEndDate: string; newEndDate: string; extraDays: number; amountMinor: number; currency: string; newTotalDays: number }
  | { ok: false; message: string };

type Extension = {
  id: string;
  newEndDate: string;
  extraDays: number;
  amountMinor: number;
  currency: string;
  status: 'pending_payment' | 'paid' | 'cancelled';
  cancelReason: string | null;
  reference?: string | null;
  testMode?: boolean;
};

type LateInfo = { lateDays: number; feePerDayMinor: number; accruedMinor: number; maxChargeMinor: number; currency: string };

const STATUS: Record<Extension['status'], { text: string; tone: 'neutral' | 'ok' | 'warn' | 'bad' }> = {
  pending_payment: { text: 'Waiting for payment', tone: 'warn' },
  paid: { text: 'Extended', tone: 'ok' },
  cancelled: { text: 'Not extended', tone: 'bad' },
};

export default function ExtendScreen({ bookingId }: { bookingId: string }) {
  const [booking, setBooking] = useState<BookingDetail | null>(null);
  const [items, setItems] = useState<Extension[]>([]);
  const [late, setLate] = useState<LateInfo | null>(null);
  const [error, setError] = useState('');
  const [newEnd, setNewEnd] = useState('');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [tone, setTone] = useState<'ok' | 'error' | 'info'>('info');

  const base = `/bookings/${encodeURIComponent(bookingId)}`;

  const load = useCallback(async () => {
    const [detail, list, lateFee] = await Promise.all([
      request<BookingDetail>(base),
      request<{ items: Extension[] }>(`${base}/extensions`),
      request<LateInfo>(`${base}/late-fee`),
    ]);
    if (!detail.ok) {
      setError(describeError(detail.error));
      return;
    }
    setError('');
    setBooking(detail.data);
    if (list.ok) {
      setItems(list.data.items);
    }
    setLate(lateFee.ok && lateFee.data.lateDays > 0 ? lateFee.data : null);
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  const waiting = items.find((item) => item.status === 'pending_payment');
  useEffect(() => {
    if (!waiting) {
      return undefined;
    }
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [waiting, load]);

  async function seePrice() {
    setBusy(true);
    setMessage('');
    setQuote(null);
    const result = await request<Quote>(`${base}/extension-quote`, { method: 'POST', body: { newEndDate: newEnd.trim() } });
    setBusy(false);
    if (!result.ok) {
      setTone('error');
      setMessage(describeError(result.error));
      return;
    }
    setQuote(result.data);
  }

  async function extend() {
    setBusy(true);
    setMessage('');
    const result = await request<{ status: 'paid' | 'pending'; payment?: { instructions?: string } }>(`${base}/extend`, {
      method: 'POST',
      body: { newEndDate: newEnd.trim(), ...(phone.trim() ? { phone: phone.trim() } : {}) },
    });
    setBusy(false);
    if (!result.ok) {
      setTone('error');
      setMessage(describeError(result.error));
      return;
    }
    setQuote(null);
    setNewEnd('');
    setTone('ok');
    setMessage(
      result.data.status === 'paid'
        ? 'Your rental was extended. Enjoy the extra days.'
        : `${result.data.payment?.instructions ?? 'Payment started. We are waiting for the payment provider to confirm it.'} Please do not pay again.`,
    );
    await load();
  }

  if (error && !booking) {
    return <View style={{ padding: 16 }}><Message text={error} tone="error" /></View>;
  }
  if (!booking) {
    return <Spinner />;
  }

  const info = booking.booking;
  const askPhone = booking.payment?.provider === 'mpesa';
  const canExtend = info.status === 'in_progress';

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Heading>
        Extend: {info.carMake} {info.carModel}
      </Heading>
      <Muted>
        You return the car on {formatDate(info.endDate)}. You can keep it longer if nobody else has it booked. You pay only for
        the extra days at the same daily price, and there is no extra deposit.
      </Muted>
      <View style={{ height: 12 }} />
      <Message text={message} tone={tone} />

      {late ? (
        <Message
          text={`Your rental is ${late.lateDays} ${late.lateDays === 1 ? 'day' : 'days'} overdue. A late day costs ${formatMoney(late.feePerDayMinor, late.currency)}, ${formatMoney(late.accruedMinor, late.currency)} so far, and it is kept from your deposit when the car comes back. Return the car to the hub, or extend below: you then pay the normal daily price for these days instead of the late fee.`}
          tone="error"
        />
      ) : null}

      {waiting ? (
        <Message
          text={`Waiting for your payment to be confirmed for ${waiting.extraDays} extra ${waiting.extraDays === 1 ? 'day' : 'days'} until ${formatDate(waiting.newEndDate)} (${formatMoney(waiting.amountMinor, waiting.currency)}). ${askPhone ? 'Check your phone and enter your M-Pesa PIN. ' : ''}This screen updates by itself. Please do not pay again.`}
          tone="info"
        />
      ) : null}

      {!canExtend ? (
        <Message text="You can extend a rental while you have the car, after you confirmed that you received it." tone="info" />
      ) : !waiting ? (
        <Card>
          <Input label="New return date" value={newEnd} onChangeText={(text) => { setNewEnd(text); setQuote(null); }} placeholder="2026-12-30" autoCorrect={false} />
          <Button title="See the price" kind="ghost" loading={busy} disabled={!DATE_PATTERN.test(newEnd.trim())} onPress={() => void seePrice()} />

          {quote && !quote.ok ? <Message text={quote.message} tone="error" /> : null}
          {quote && quote.ok ? (
            <View style={{ marginTop: 8 }}>
              <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>
                {quote.extraDays} extra {quote.extraDays === 1 ? 'day' : 'days'}: {formatMoney(quote.amountMinor, quote.currency)}
              </Text>
              <Muted>
                You return it on {formatDate(quote.newEndDate)} instead of {formatDate(quote.oldEndDate)}: {quote.newTotalDays} days in total.
              </Muted>
              {askPhone ? (
                <>
                  <Input label="M-Pesa phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="0712 345 678" maxLength={20} />
                  <Muted>You will get a prompt on this phone. Enter your M-Pesa PIN to approve it.</Muted>
                </>
              ) : null}
              <View style={{ height: 8 }} />
              <Button
                title={`${askPhone ? 'Extend and pay with M-Pesa' : 'Extend and pay'} ${formatMoney(quote.amountMinor, quote.currency)}`}
                loading={busy}
                disabled={askPhone && phone.trim().length < 9}
                onPress={() => void extend()}
              />
            </View>
          ) : null}
        </Card>
      ) : null}

      {items.length > 0 ? (
        <>
          <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginVertical: 8 }}>Your extensions</Text>
          {items.map((item) => (
            <Card key={item.id}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>
                  {item.extraDays} {item.extraDays === 1 ? 'day' : 'days'}, until {formatDate(item.newEndDate)}
                </Text>
                <Badge text={STATUS[item.status].text} tone={STATUS[item.status].tone} />
              </View>
              <Muted>{formatMoney(item.amountMinor, item.currency)}</Muted>
              {item.status === 'cancelled' && item.cancelReason ? <Muted>{item.cancelReason}</Muted> : null}
            </Card>
          ))}
        </>
      ) : null}
    </ScrollView>
  );
}

// File: mobile/src/screens/ExtendScreen.tsx
// END OF FILE