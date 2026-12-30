// Project: Via Nostra
// File: mobile/src/screens/BookingScreen.tsx
// Purpose: One booking: its status, dates, price and the hub to collect the car from, and
//          the buttons that fit the stage: pay (asking for the M-Pesa phone number when
//          the site uses M-Pesa, then waiting for the payment to be confirmed with the
//          screen refreshing by itself), see the receipt and add the rental to the phone's
//          calendar once paid, message the owner, see the condition photos, confirm that
//          the car was received, extend the rental while the renter has the car, report a
//          problem while the rental is under way or after it, or cancel. For test payments
//          it also shows buttons that play the payment provider. The hub can be called from
//          here, and while the renter has the car there is help for emergencies. On a paid
//          booking the renter can read and accept the rental agreement.

import { useCallback, useEffect, useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import AgreementCard from '../AgreementCard';
import { describeError, request } from '../api';
import { API_URL } from '../config';
import { formatDate, formatDateTime, formatMoney } from '../format';
import { useNav } from '../nav';
import { colors } from '../theme';
import type { BookingDetail, BookingStatus } from '../types';
import { Badge, Button, Card, Heading, Input, Message, Muted, Spinner } from '../ui';

// A dispute can be opened while a rental is under way and for a while after it (the API
// checks the exact window).
const DISPUTE_STATUSES: BookingStatus[] = ['handed_over', 'in_progress', 'completed'];

// The bookings where the renter and the owner can write to each other and see the photos.
export const CHAT_STATUSES: BookingStatus[] = ['confirmed', 'handed_over', 'in_progress', 'completed'];

// The bookings still to come or under way, which are worth putting in the calendar.
const CALENDAR_STATUSES: BookingStatus[] = ['confirmed', 'handed_over', 'in_progress'];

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
  const nav = useNav();
  const [data, setData] = useState<BookingDetail | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [tone, setTone] = useState<'ok' | 'error' | 'info'>('info');
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [phone, setPhone] = useState('');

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

  // Asks for a private link that lasts 5 minutes and opens it, so the phone offers to add the
  // rental to its calendar.
  async function addToCalendar() {
    setBusy(true);
    setMessage('');
    const result = await request<{ path: string }>(`/bookings/${encodeURIComponent(id)}/calendar-link`, { method: 'POST' });
    setBusy(false);
    if (!result.ok) {
      setTone('error');
      setMessage(describeError(result.error));
      return;
    }
    await Linking.openURL(`${API_URL}${result.data.path}`).catch(() => {
      setTone('error');
      setMessage('Your phone could not open the calendar file.');
    });
  }

  if (error && !data) {
    return <View style={{ padding: 16 }}><Message text={error} tone="error" /></View>;
  }
  if (!data) {
    return <Spinner />;
  }

  const { booking, hub, paymentAttempt: attempt } = data;
  const provider = data.payment?.provider ?? '';
  const askPhone = provider === 'mpesa';
  const isTest = provider.startsWith('test');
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
        <View style={{ height: 10 }} />
        {booking.status === 'in_progress' ? (
          <Button title="Extend this rental" onPress={() => nav.push({ name: 'extend', bookingId: booking.id })} />
        ) : null}
        {booking.paidAt ? (
          <Button title="See your receipt" kind="ghost" onPress={() => nav.push({ name: 'receipt', bookingId: booking.id, kind: 'payment' })} />
        ) : null}
        {CALENDAR_STATUSES.includes(booking.status) ? (
          <Button title="Add to my calendar" kind="ghost" disabled={busy} onPress={() => void addToCalendar()} />
        ) : null}
        {CHAT_STATUSES.includes(booking.status) ? (
          <>
            <Button title="Message the owner" kind="ghost" onPress={() => nav.push({ name: 'chat', bookingId: booking.id })} />
            <Button title="Condition photos" kind="ghost" onPress={() => nav.push({ name: 'bookingPhotos', bookingId: booking.id })} />
          </>
        ) : null}
        {DISPUTE_STATUSES.includes(booking.status) ? (
          <Button title="Report a problem" kind="ghost" onPress={() => nav.push({ name: 'newDispute', bookingId: booking.id })} />
        ) : null}
      </Card>

      {booking.paidAt && CALENDAR_STATUSES.includes(booking.status) ? <AgreementCard bookingId={booking.id} /> : null}

      {hub ? (
        <Card>
          <Text style={{ fontWeight: '700', color: colors.text }}>Collect and return at</Text>
          <Text style={{ color: colors.text }}>{hub.name}</Text>
          <Muted>
            {hub.address}, {hub.city}
          </Muted>
          {hub.openingHours ? <Muted>Open {hub.openingHours}</Muted> : null}
          {hub.contactPhone ? (
            <Button
              title={`Call the hub: ${hub.contactPhone}`}
              kind="ghost"
              onPress={() => void Linking.openURL(`tel:${(hub.contactPhone ?? '').replace(/\s/g, '')}`)}
            />
          ) : null}
          <Muted>Bring your ID. Staff check it before handing over the car.</Muted>
        </Card>
      ) : null}

      {booking.status === 'handed_over' || booking.status === 'in_progress' ? (
        <Card>
          <Text style={{ fontWeight: '700', color: colors.text }}>Accident or breakdown?</Text>
          <Muted>
            Get to a safe place. If anyone is hurt or in danger, call the emergency number first. Report an accident or
            theft to the police, take photos, and tell the hub. Do not pay anyone privately.
          </Muted>
          <View style={{ height: 8 }} />
          <Button title="Emergency: call 999" kind="danger" onPress={() => void Linking.openURL('tel:999')} />
        </Card>
      ) : null}

      {waiting ? (
        <Card>
          <Message
            text={`Waiting for your payment to be confirmed. ${askPhone ? 'Check your phone and enter your M-Pesa PIN to approve it. ' : ''}This usually takes a few seconds, and this screen updates by itself. Please do not pay again.`}
            tone="info"
          />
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
          {askPhone ? (
            <>
              <Input label="M-Pesa phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="0712 345 678" maxLength={20} />
              <Muted>You will get a prompt on this phone. Enter your M-Pesa PIN to approve it.</Muted>
              <View style={{ height: 8 }} />
            </>
          ) : null}
          <Button
            title={`${askPhone ? 'Pay with M-Pesa' : 'Pay'} ${formatMoney(total, booking.currency)}`}
            loading={busy}
            disabled={askPhone && phone.trim().length < 9}
            onPress={() =>
              void act(
                `${base}/pay`,
                askPhone ? { phone: phone.trim() } : undefined,
                askPhone ? 'Check your phone and enter your M-Pesa PIN.' : 'Payment started.',
              )
            }
          />
          <Muted>
            {booking.expiresAt ? `Pay before ${formatDateTime(booking.expiresAt)}. ` : ''}
            {isTest ? 'This is a test payment: no real money is charged.' : ''}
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