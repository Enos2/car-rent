// Project: Via Nostra
// File: mobile/src/AgreementCard.tsx
// Purpose: Lets the renter read and accept the rental agreement on a paid booking. The
//          conditions must say the same as frontend/components/AgreementSheet.tsx.

import { useCallback, useEffect, useState } from 'react';
import { Text } from 'react-native';
import { describeError, request } from './api';
import { formatDateTime } from './format';
import { colors } from './theme';
import { Button, Card, Message, Muted } from './ui';

const CONDITIONS = [
  'Only the renter named here may drive the car, with a valid driving licence.',
  'The renter keeps to the traffic laws and pays fines, tolls and parking charges from the rental.',
  'The car is returned to the same hub, on time, in the condition received and with the same fuel level.',
  'Any accident, damage, theft or breakdown is reported to the hub at once, and to the police where required.',
  'Damage found at return may be taken from the deposit, with a written reason.',
  'The Via Nostra Terms and Conditions and Rental Rules also apply.',
];

type Agreement = { acceptedAt: string | null; currentVersion: string };

export default function AgreementCard({ bookingId }: { bookingId: string }) {
  const [agreement, setAgreement] = useState<Agreement | null>(null);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const path = `/bookings/${encodeURIComponent(bookingId)}/agreement`;

  const load = useCallback(async () => {
    const result = await request<Agreement>(path);
    if (result.ok) {
      setAgreement(result.data);
    }
  }, [path]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!agreement) {
    return null;
  }

  async function accept(version: string) {
    setBusy(true);
    setError('');
    const result = await request(`${path}/accept`, { method: 'POST', body: { version } });
    setBusy(false);
    if (!result.ok) {
      setError(describeError(result.error));
    }
    await load();
  }

  return (
    <Card>
      <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 6 }}>Rental agreement</Text>
      <Message text={error} tone="error" />
      {agreement.acceptedAt ? <Muted>You accepted it on {formatDateTime(agreement.acceptedAt)}.</Muted> : null}
      {reading ? CONDITIONS.map((condition) => <Muted key={condition}>{condition}</Muted>) : null}
      <Button title={reading ? 'Hide the conditions' : 'Read the conditions'} kind="ghost" onPress={() => setReading(!reading)} />
      {!agreement.acceptedAt && reading ? (
        <Button title="I have read it and I accept" loading={busy} onPress={() => void accept(agreement.currentVersion)} />
      ) : null}
    </Card>
  );
}

// File: mobile/src/AgreementCard.tsx
// END OF FILE