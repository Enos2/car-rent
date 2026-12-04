// Project: Via Nostra
// File: mobile/src/screens/BookingScreen.tsx
// Purpose: One booking: its status, dates, price and the hub to collect the car from, and
//          the buttons that fit the stage: pay (waiting for the payment provider, with
//          the screen refreshing by itself), confirm that the car was received, or
//          cancel. For test payments it also shows buttons that play the provider.

import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { formatDate, formatDateTime, formatMoney } from '../format';
import { colors } from '../theme';
import type { BookingDetail, BookingStatus } from '../types';
import { Badge, Button, Card, Heading, Input, Message, Muted, Spinner } from '../ui';

export function statusLabel(status: BookingStatus): { text: string; tone: 'neutral' | 'ok' | 'warn' | 'bad' } {
  switch (status) {
    case 'pending_payment':
      return { text: 'Waiting for payment', tone: 'warn' };
    case 'confirmed':
      return { text: 'Confirmed', tone: 'ok' };
    case 'handed_over':
      return { text: 'Car handed over', tone: 'ok' };
    case 'in_progress':
      return { text: 'In progress', tone: 'ok' };
    case 'completed':
      return { text: 'Completed', tone: 'neutral' };
    case 'cancelled':
      return { text: 'Cancelled', tone: 'bad' };
    case 'expired':
      return { text: 'Expired', tone: 'bad' };
  }
}

export default function BookingScreen({ id }: { id: string }) {
  const [data, setData] = useState<BookingDetail | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [tone, setTone] = useState<'ok' | 'error' | 'info'>('info');
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    const result = await request<BookingDetail>(`/bookings/${encodeURIComponent(id)}`);
    if (!result.ok) {
      setError(describeError(result.error));
      return;
    }
    setError('');
    setData(result.data);
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const waiting = data?.booking.status === 'pending_payment' && data.paymentAttempt?.status === 'pending';
  useEffect(() => {
    if (!waiting) {
      return;
    }
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [waiting, load]);

  async function act(path: string, body: unknown, success: string) {
    setBusy(true);
    setMessage('');
    const result = await request<unknown>(path, { method: 'POST', body });
    setBusy(false);
    if (!result.ok) {
      setTone('error');
      setMessage(describeError(result.error));
    } else {
      setTone('ok');
      setMessage(success);
      setCancelling(false);
    }
    await load();
  }

  if (error && !data) {
    return <View style={{ padding: 16 }}><Message text={error} tone="error" /></View>;
  }
  if (!data) {
    return <Spinner />;
  }

  const { booking, hub, paymentAttempt: attempt } = data;
  const label = statusLabel(booking.status);
  const total = booking.subtotalMinor + booking.depositMinor;
  const base = `/bookings/${encodeURIComponent(booking.id)}`;
  const canPay = booking.status === 'pending_payment' && !waiting && attempt?.status !== 'needs_review';

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Heading>
        {booking.carMake} {booking.carModel}
      </Heading>
      <Badge text={label.text} tone={label.tone} />
      <View style={{ height: 12 }} />
      <Message text={message} tone={tone} />

      <Card>
        <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>{formatMoney(total, booking.currency)}</Text>
        <Muted>
          {formatDate(booking.startDate)} to {formatDate(booking.endDate)} ({booking.days} {booking.days === 1 ? 'day' : 'days'})
        </Muted>
        <Muted>
          Rental {formatMoney(booking.subtotalMinor, booking.currency)} + refundable deposit {formatMoney(booking.depositMinor, booking.currency)}
        </Muted>
        {booking.refundMinor !== null ? <Muted>Refunded to you: {formatMoney(booking.refundMinor, booking.currency)}</Muted> : null}
      </Card>

      {hub ? (
        <Card>
          <Text style={{ fontWeight: '700', color: colors.text }}>Collect and return at</Text>
          <Text style={{ color: colors.text }}>{hub.name}</Text>
          <Muted>
            {hub.address}, {hub.city}
          </Muted>
          {hub.openingHours ? <Muted>Open {hub.openingHours}</Muted> : null}
          {hub.contactPhone ? <Muted>{hub.contactPhone}</Muted> : null}
          <Muted>Bring your ID. Staff check it before handing over the car.</Muted>
        </Card>
      ) : null}

      {waiting ? (
        <Card>
          <Message text="Waiting for your payment to be confirmed. This usually takes a few seconds, and this screen updates by itself. Please do not pay again." tone="info" />
          {booking.expiresAt ? <Muted>The car is held for you until {formatDateTime(booking.expiresAt)}.</Muted> : null}
          {attempt?.testMode && attempt.reference ? (
            <View style={{ marginTop: 12 }}>
              <Button
                title="Test: provider confirms"
                kind="ok"
                loading={busy}
                onPress={() => void act(`/dev/payments/${encodeURIComponent(attempt.reference ?? '')}/succeed`, undefined, 'The test provider confirmed the payment.')}
              />
              <Button
                title="Test: provider declines"
                kind="danger"
                loading={busy}
                onPress={() => void act(`/dev/payments/${encodeURIComponent(attempt.reference ?? '')}/fail`, undefined, 'The test provider declined the payment.')}
              />
            </View>
          ) : null}
        </Card>
      ) : null}

      {booking.status === 'pending_payment' && attempt?.status === 'needs_review' ? (
        <Message text="We are checking your payment: the amount we received did not match what we expected. Please do not pay again." tone="info" />
      ) : null}

      {canPay ? (
        <Card>
          {attempt?.status === 'failed' ? (
            <Message text={`Your last payment did not go through${attempt.failureReason ? `: ${attempt.failureReason}` : ''}. You can try again.`} tone="error" />
          ) : null}
          <Button title={`Pay ${formatMoney(total, booking.currency)}`} loading={busy} onPress={() => void act(`${base}/pay`, undefined, 'Payment started.')} />
          <Muted>
            {booking.expiresAt ? `Pay before ${formatDateTime(booking.expiresAt)}. ` : ''}This is a test payment: no real money is charged.
          </Muted>
        </Card>
      ) : null}

      {booking.status === 'handed_over' ? (
        <Card>
          <Text style={{ color: colors.text, marginBottom: 8 }}>The hub has handed you the car. Do you have it?</Text>
          <Button title="Yes, I received the car" loading={busy} onPress={() => void act(`${base}/confirm-receipt`, undefined, 'Thank you. The owner has been paid and your rental is under way.')} />
          <Muted>Confirming releases the rental payment to the owner. Your deposit stays held until you return the car.</Muted>
        </Card>
      ) : null}

      {booking.status === 'in_progress' ? <Muted>Return the car to the hub by {formatDate(booking.endDate)}.</Muted> : null}

      {booking.status === 'pending_payment' || booking.status === 'confirmed' ? (
        cancelling ? (
          <Card>
            <Input label="Why are you cancelling?" value={reason} onChangeText={setReason} maxLength={500} />
            {booking.status === 'confirmed' ? (
              <Muted>Full refund more than 48 hours before pick-up. Closer to the date you get your deposit and half the rental back. After the start date the rental is not refunded.</Muted>
            ) : null}
            <View style={{ height: 10 }} />
            <Button title="Cancel booking" kind="danger" loading={busy} disabled={reason.trim().length < 5} onPress={() => void act(`${base}/cancel`, { reason: reason.trim() }, 'Your booking was cancelled.')} />
            <Button title="Keep my booking" kind="ghost" onPress={() => setCancelling(false)} />
          </Card>
        ) : (
          <Button title="Cancel this booking" kind="ghost" onPress={() => setCancelling(true)} />
        )
      ) : null}
    </ScrollView>
  );
}

// File: mobile/src/screens/BookingScreen.tsx
// END OF FILE