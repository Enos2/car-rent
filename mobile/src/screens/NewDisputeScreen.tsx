// Project: Via Nostra
// File: mobile/src/screens/NewDisputeScreen.tsx
// Purpose: Opening a dispute: the person picks one of the bookings the API says are
//          eligible (a rental under way, or returned in the last 14 days), or arrives
//          with one already chosen from a booking's "Report a problem" button, chooses
//          what the problem is about and describes it (at least 20 characters). The
//          other person is told, and the conversation opens.

import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { Chip } from '../chips';
import { CATEGORIES } from '../disputeLabels';
import { formatDate } from '../format';
import { useNav } from '../nav';
import { colors } from '../theme';
import { Button, Card, Heading, Input, Message, Muted, Spinner } from '../ui';

type Eligible = {
  bookingId: string;
  carMake: string;
  carModel: string;
  startDate: string;
  endDate: string;
  status: string;
  myRole: 'renter' | 'owner';
};

const MIN_LENGTH = 20;

export default function NewDisputeScreen({ bookingId: initialBookingId }: { bookingId?: string }) {
  const nav = useNav();
  const [items, setItems] = useState<Eligible[] | null>(null);
  const [bookingId, setBookingId] = useState('');
  const [category, setCategory] = useState('car_damage');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let alive = true;
    void request<{ items: Eligible[] }>('/disputes/eligible').then((result) => {
      if (!alive) {
        return;
      }
      if (!result.ok) {
        setItems([]);
        setMessage(describeError(result.error));
        return;
      }
      const chosen = result.data.items.find((entry) => entry.bookingId === initialBookingId);
      setItems(result.data.items);
      setBookingId(chosen?.bookingId ?? result.data.items[0]?.bookingId ?? '');
      if (initialBookingId && !chosen) {
        setMessage('That rental cannot have a dispute opened right now. It may already have one, or the 14 days after the return may have passed.');
      }
    });
    return () => {
      alive = false;
    };
  }, [initialBookingId]);

  async function open() {
    setBusy(true);
    setMessage('');
    const result = await request<{ dispute: { id: string } }>('/disputes', {
      method: 'POST',
      body: { bookingId, category, description: description.trim() },
    });
    setBusy(false);
    if (!result.ok) {
      setMessage(describeError(result.error));
      return;
    }
    nav.replace({ name: 'dispute', id: result.data.dispute.id });
  }

  if (!items) {
    return <Spinner />;
  }

  const length = description.trim().length;

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Heading>Open a dispute</Heading>
      <Muted>
        If something went wrong with a rental, tell us. The other person is told and can reply, and our support team can step in. A dispute can be opened while a rental is under way or for 14 days after the car is returned.
      </Muted>
      <View style={{ height: 12 }} />
      <Message text={message} tone="error" />

      {items.length === 0 ? (
        <Message text="You have no rental that can have a dispute right now." tone="info" />
      ) : (
        <>
          <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 8 }}>Which rental?</Text>
          {items.map((item) => (
            <Pressable key={item.bookingId} onPress={() => setBookingId(item.bookingId)}>
              <Card style={item.bookingId === bookingId ? { borderColor: colors.primary, borderWidth: 2 } : undefined}>
                <Text style={{ fontWeight: '700', color: colors.text }}>
                  {item.carMake} {item.carModel}
                </Text>
                <Muted>
                  {formatDate(item.startDate)} to {formatDate(item.endDate)} · you were the {item.myRole}
                </Muted>
              </Card>
            </Pressable>
          ))}

          <Text style={{ fontWeight: '700', color: colors.text, marginVertical: 8 }}>What is it about?</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {CATEGORIES.map((entry) => (
              <Chip key={entry.value} text={entry.label} selected={entry.value === category} onPress={() => setCategory(entry.value)} />
            ))}
          </View>

          <Input
            label={`What happened? (${length}/${MIN_LENGTH} characters at least)`}
            value={description}
            onChangeText={setDescription}
            multiline
            maxLength={2000}
            style={{ minHeight: 120 }}
          />
          <Button title="Open the dispute" loading={busy} disabled={!bookingId || length < MIN_LENGTH} onPress={() => void open()} />
          <Muted>After you open it you can add photos as evidence.</Muted>
        </>
      )}
    </ScrollView>
  );
}

// File: mobile/src/screens/NewDisputeScreen.tsx
// END OF FILE