// Project: Via Nostra
// File: mobile/src/screens/ReceiptScreen.tsx
// Purpose: A renter's payment receipt or an owner's earnings statement for one booking,
//          shown on screen with its number, the amounts, how it was paid (with the
//          M-Pesa code) and the notes. A button shares it as text, for example by
//          WhatsApp or email.

import { useEffect, useState } from 'react';
import { ScrollView, Share, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { formatDate, formatMoney } from '../format';
import { colors } from '../theme';
import { Button, Card, Heading, Message, Muted, Spinner } from '../ui';

type ReceiptData = {
  kind: 'payment' | 'owner_statement';
  number: string;
  issuedAt: string;
  currency: string;
  party: { label: string; name: string };
  booking: {
    car: string;
    plateNumber: string;
    startDate: string;
    endDate: string;
    hubName: string;
    hubAddress: string;
    hubCity: string;
  };
  lines: Array<{ label: string; amountMinor: number }>;
  totalLabel: string;
  totalMinor: number;
  payment: { method: string; code: string | null } | null;
  notes: string[];
};

export default function ReceiptScreen({
  bookingId,
  kind,
}: {
  bookingId: string;
  kind: 'payment' | 'owner_statement';
}) {
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    const path = kind === 'payment' ? 'receipt' : 'owner-statement';
    void request<{ receipt: ReceiptData }>(`/bookings/${encodeURIComponent(bookingId)}/${path}`).then((result) => {
      if (!alive) {
        return;
      }
      if (result.ok) {
        setReceipt(result.data.receipt);
      } else {
        setError(describeError(result.error));
      }
    });
    return () => {
      alive = false;
    };
  }, [bookingId, kind]);

  if (error) {
    return <View style={{ padding: 16 }}><Message text={error} tone="error" /></View>;
  }
  if (!receipt) {
    return <Spinner />;
  }

  const title = receipt.kind === 'payment' ? 'Payment receipt' : 'Earnings statement';
  const { booking } = receipt;

  function asText(): string {
    const lines = [
      `Via Nostra: ${title} ${receipt?.number ?? ''}`,
      `${booking.car} (${booking.plateNumber}), ${formatDate(booking.startDate)} to ${formatDate(booking.endDate)}`,
      ...(receipt?.lines ?? []).map((line) => `${line.label}: ${formatMoney(line.amountMinor, receipt?.currency ?? '')}`),
      `${receipt?.totalLabel}: ${formatMoney(receipt?.totalMinor ?? 0, receipt?.currency ?? '')}`,
    ];
    if (receipt?.payment) {
      lines.push(`Paid with ${receipt.payment.method}${receipt.payment.code ? `, code ${receipt.payment.code}` : ''}`);
    }
    return lines.join('\n');
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <Heading>{title}</Heading>
      <Muted>
        {receipt.number} · issued {formatDate(receipt.issuedAt)}
      </Muted>
      <View style={{ height: 12 }} />

      {receipt.payment?.method.startsWith('Test') ? (
        <Message text="TEST PAYMENT: no real money was paid. This is not a real receipt." tone="error" />
      ) : null}

      <Card>
        <Text style={{ fontWeight: '700', color: colors.text }}>
          {receipt.party.label}: {receipt.party.name}
        </Text>
        <Muted>
          {booking.car} ({booking.plateNumber})
        </Muted>
        <Muted>
          {formatDate(booking.startDate)} to {formatDate(booking.endDate)}
        </Muted>
        <Muted>
          {booking.hubName}, {booking.hubAddress ? `${booking.hubAddress}, ` : ''}
          {booking.hubCity}
        </Muted>
      </Card>

      <Card>
        {receipt.lines.map((line) => (
          <View key={line.label} style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
            <Text style={{ color: colors.text, flex: 1 }}>{line.label}</Text>
            <Text style={{ color: colors.text }}>{formatMoney(line.amountMinor, receipt.currency)}</Text>
          </View>
        ))}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
          <Text style={{ fontWeight: '800', color: colors.text }}>{receipt.totalLabel}</Text>
          <Text style={{ fontWeight: '800', color: colors.text }}>{formatMoney(receipt.totalMinor, receipt.currency)}</Text>
        </View>
      </Card>

      {receipt.payment ? (
        <Card>
          <Text style={{ color: colors.text }}>Paid with {receipt.payment.method}</Text>
          {receipt.payment.code ? <Muted>Transaction code: {receipt.payment.code}</Muted> : null}
        </Card>
      ) : null}

      {receipt.notes.map((note) => (
        <Muted key={note}>{note}</Muted>
      ))}
      <View style={{ height: 12 }} />
      <Button title="Share" onPress={() => void Share.share({ message: asText() })} />
      <Muted>A PDF copy is available on the website, on the booking page.</Muted>
    </ScrollView>
  );
}

// File: mobile/src/screens/ReceiptScreen.tsx
// END OF FILE