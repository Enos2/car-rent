// Project: Via Nostra
// File: mobile/src/screens/AccountScreen.tsx
// Purpose: The person's account: their name, email and verification status, a button to
//          turn push notifications on for this phone, what to do on the website
//          (identity verification, owner tools, security settings), and the button to
//          log out of this device.

import { useEffect, useState } from 'react';
import { Linking, ScrollView, Text } from 'react-native';
import { API_URL, WEB_URL } from '../config';
import { enablePush, isPushOn } from '../push';
import { useSession } from '../session';
import { colors } from '../theme';
import { Badge, Button, Card, Heading, Message, Muted } from '../ui';

const STATUS: Record<string, { text: string; tone: 'neutral' | 'ok' | 'warn' | 'bad' }> = {
  verified: { text: 'Verified', tone: 'ok' },
  pending: { text: 'Documents being reviewed', tone: 'warn' },
  rejected: { text: 'Verification needs changes', tone: 'bad' },
  unverified: { text: 'Not verified yet', tone: 'warn' },
};

export default function AccountScreen() {
  const { user, logout } = useSession();
  const [pushOn, setPushOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [tone, setTone] = useState<'ok' | 'error' | 'info'>('info');

  useEffect(() => {
    void isPushOn().then(setPushOn);
  }, []);

  if (!user) {
    return null;
  }
  const status = STATUS[user.verificationStatus] ?? { text: user.verificationStatus, tone: 'neutral' as const };

  async function turnOn() {
    setBusy(true);
    setMessage('');
    const result = await enablePush();
    setBusy(false);
    if (result.ok) {
      setPushOn(true);
      setTone('ok');
      setMessage('Notifications are on for this phone.');
    } else {
      setTone('error');
      setMessage(result.message);
    }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <Heading>Hello, {user.fullName}</Heading>

      {user.verificationStatus !== 'verified' ? (
        <Message text="You must be verified before you can book a car. Upload your documents on the website." tone="info" />
      ) : null}
      {!user.emailVerified ? (
        <Message text="Please confirm your email address with the link we sent you. You need it to upload identity documents." tone="info" />
      ) : null}

      <Card>
        <Badge text={status.text} tone={status.tone} />
        <Text style={{ color: colors.text, marginTop: 10 }}>{user.email}</Text>
        <Muted>Roles: {user.roles.join(', ')}</Muted>
      </Card>

      <Card>
        <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 6 }}>Notifications</Text>
        <Message text={message} tone={tone} />
        {pushOn ? (
          <Muted>On for this phone. You are told about bookings, payments, cars and security.</Muted>
        ) : (
          <>
            <Muted>Get told on this phone when a booking is paid, a car is handed over or a payout is made.</Muted>
            <Button title="Turn on notifications" loading={busy} onPress={() => void turnOn()} />
          </>
        )}
      </Card>

      <Button title="Verify, owner tools and security (website)" kind="ghost" onPress={() => void Linking.openURL(`${WEB_URL}/account`)} />
      <Button title="Log out of this device" kind="danger" onPress={() => void logout()} />
      <Muted>Server: {API_URL}</Muted>
    </ScrollView>
  );
}

// File: mobile/src/screens/AccountScreen.tsx
// END OF FILE