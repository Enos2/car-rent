// Project: Via Nostra
// File: mobile/src/screens/HelpScreen.tsx
// Purpose: Lets a logged-in person send a message to support and read their earlier
//          messages with our answers, with safety tips. Shown from the account screen;
//          the Android back button returns there.

import { useCallback, useEffect, useState } from 'react';
import { BackHandler, ScrollView, Text } from 'react-native';
import { describeError, request } from '../api';
import { useSession } from '../session';
import { colors } from '../theme';
import { Badge, Button, Card, Heading, Input, Message, Muted, Spinner } from '../ui';

const SAFETY_TIPS = [
  'Pay only through Via Nostra. We cannot protect money sent straight to an owner or renter.',
  'Never share your password, M-Pesa PIN or login code. Our team will not ask for them.',
  'Collect and return the car at the hub, where its condition is recorded.',
  'Check the car before you confirm that you received it.',
];

type SupportMessage = { id: string; subject: string; message: string; reply: string | null; resolvedAt: string | null };

export default function HelpScreen({ onClose }: { onClose: () => void }) {
  const { user } = useSession();
  const [items, setItems] = useState<SupportMessage[] | null>(null);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [tone, setTone] = useState<'ok' | 'error' | 'info'>('info');

  const load = useCallback(async () => {
    const result = await request<{ items: SupportMessage[] }>('/account/support');
    if (result.ok) {
      setItems(result.data.items);
    } else {
      setItems([]);
      setTone('info');
      setNote(describeError(result.error));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => listener.remove();
  }, [onClose]);

  if (!user) {
    return null;
  }

  async function send() {
    if (!user) {
      return;
    }
    setBusy(true);
    setNote('');
    const result = await request('/support', {
      method: 'POST',
      body: { name: user.fullName, email: user.email, subject: subject.trim(), message: message.trim() },
    });
    setBusy(false);
    if (result.ok) {
      setSubject('');
      setMessage('');
      setTone('ok');
      setNote('Your message was sent. We will answer by email.');
      void load();
    } else {
      setTone('error');
      setNote(describeError(result.error));
    }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Button title="Back to my account" kind="ghost" onPress={onClose} />
      <Heading>Help and contact</Heading>
      <Message text={note} tone={tone} />

      <Card>
        <Input label="Subject" value={subject} onChangeText={setSubject} maxLength={150} />
        <Input
          label="Message (at least 10 characters)"
          value={message}
          onChangeText={setMessage}
          maxLength={3000}
          multiline
          style={{ minHeight: 110, textAlignVertical: 'top' }}
        />
        <Button
          title="Send message"
          loading={busy}
          disabled={subject.trim().length < 3 || message.trim().length < 10}
          onPress={() => void send()}
        />
      </Card>

      {items === null ? <Spinner /> : null}
      {items?.map((item) => (
        <Card key={item.id}>
          <Badge text={item.resolvedAt ? 'Closed' : 'Waiting for an answer'} tone={item.resolvedAt ? 'ok' : 'warn'} />
          <Text style={{ fontWeight: '700', color: colors.text, marginVertical: 6 }}>{item.subject}</Text>
          <Muted>{item.message}</Muted>
          {item.reply ? <Text style={{ color: colors.text, marginTop: 8 }}>Our answer: {item.reply}</Text> : null}
        </Card>
      ))}

      <Card>
        <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 6 }}>Stay safe</Text>
        {SAFETY_TIPS.map((tip) => (
          <Muted key={tip}>{tip}</Muted>
        ))}
      </Card>
    </ScrollView>
  );
}

// File: mobile/src/screens/HelpScreen.tsx
// END OF FILE