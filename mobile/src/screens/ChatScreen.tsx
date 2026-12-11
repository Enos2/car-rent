// Project: Via Nostra
// File: mobile/src/screens/ChatScreen.tsx
// Purpose: The conversation on a booking, for the renter and the owner: every message
//          with who wrote it, a box to write a new one while the conversation is open,
//          and a reminder to keep payments on Via Nostra. The newest message is always
//          at the bottom. It checks for new messages every 8 seconds while it is open.

import { useCallback, useEffect, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { formatDateTime } from '../format';
import { colors } from '../theme';
import { Button, Card, Input, Message, Muted, Spinner } from '../ui';

type Item = {
  id: string;
  senderRole: 'renter' | 'owner';
  senderName: string;
  body: string;
  createdAt: string;
  mine: boolean;
};

type ChatData = { messages: Item[]; canSend: boolean; reason: string | null };

const NOTICE =
  'Keep everything on Via Nostra: payments, changes of plan and agreements. Never pay outside the app. Staff can read this conversation if there is a dispute.';

export default function ChatScreen({ bookingId }: { bookingId: string }) {
  const [data, setData] = useState<ChatData | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    const result = await request<ChatData>(`/bookings/${encodeURIComponent(bookingId)}/messages`);
    if (!result.ok) {
      setError(describeError(result.error));
      return;
    }
    setError('');
    setData(result.data);
  }, [bookingId]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 8000);
    return () => clearInterval(timer);
  }, [load]);

  async function send() {
    setBusy(true);
    setMessage('');
    const result = await request<unknown>(`/bookings/${encodeURIComponent(bookingId)}/messages`, {
      method: 'POST',
      body: { body: text.trim() },
    });
    setBusy(false);
    if (!result.ok) {
      setMessage(describeError(result.error));
      return;
    }
    setText('');
    await load();
  }

  if (error && !data) {
    return <View style={{ padding: 16 }}><Message text={error} tone="error" /></View>;
  }
  if (!data) {
    return <Spinner />;
  }

  return (
    <View style={{ flex: 1 }}>
      {data.messages.length === 0 ? (
        <View style={{ flex: 1, padding: 16 }}>
          <Message text={NOTICE} tone="info" />
          <Muted>No messages yet. Say hello and agree on the pick-up time.</Muted>
        </View>
      ) : (
        <FlatList
          // An upside-down list keeps the newest message at the bottom, with no scrolling code.
          inverted
          data={[...data.messages].reverse()}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: 16 }}
          ListFooterComponent={<Message text={NOTICE} tone="info" />}
          renderItem={({ item }) => (
            <View
              style={{
                alignSelf: item.mine ? 'flex-end' : 'flex-start',
                maxWidth: '85%',
                backgroundColor: item.mine ? '#e8f0ff' : colors.surface,
                borderColor: colors.border,
                borderWidth: 1,
                borderRadius: 12,
                padding: 10,
                marginBottom: 8,
              }}
            >
              <Text style={{ fontWeight: '700', color: colors.text, fontSize: 12 }}>
                {item.mine ? 'You' : item.senderName} ({item.senderRole})
              </Text>
              <Text style={{ color: colors.text }}>{item.body}</Text>
              <Muted>{formatDateTime(item.createdAt)}</Muted>
            </View>
          )}
        />
      )}

      <Card style={{ margin: 12, marginTop: 0 }}>
        {data.canSend ? (
          <>
            <Message text={message} tone="error" />
            <Input label="Your message" value={text} onChangeText={setText} multiline maxLength={1000} style={{ minHeight: 60 }} />
            <Button title="Send" loading={busy} disabled={text.trim().length === 0} onPress={() => void send()} />
          </>
        ) : (
          <Message text={data.reason ?? 'The conversation is closed.'} tone="info" />
        )}
      </Card>
    </View>
  );
}

// File: mobile/src/screens/ChatScreen.tsx
// END OF FILE