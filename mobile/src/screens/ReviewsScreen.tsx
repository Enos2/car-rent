// Project: Via Nostra
// File: mobile/src/screens/ReviewsScreen.tsx
// Purpose: The ratings a person can still write: after a rental is returned, a renter
//          rates the car and its owner, and an owner rates the renter, within 30 days.
//          Each one is a star rating and an optional comment. The API enforces the 30
//          days and one review per rental.

import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { Chip } from '../chips';
import { formatDate } from '../format';
import { colors } from '../theme';
import { Button, Card, Heading, Input, Message, Muted, Spinner } from '../ui';

type Pending = {
  bookingId: string;
  direction: 'renter_to_owner' | 'owner_to_renter';
  carMake: string;
  carModel: string;
  otherParty: string;
  returnedAt: string;
};

const LABELS = ['1 - Terrible', '2 - Poor', '3 - Okay', '4 - Good', '5 - Excellent'];

export default function ReviewsScreen({ onChanged }: { onChanged: () => void }) {
  const [items, setItems] = useState<Pending[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState('');
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [tone, setTone] = useState<'ok' | 'error' | 'info'>('info');

  const load = useCallback(async () => {
    const result = await request<{ items: Pending[] }>('/reviews/pending');
    if (!result.ok) {
      setError(describeError(result.error));
    } else {
      setError('');
      setItems(result.data.items);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit(item: Pending) {
    setBusy(true);
    setMessage('');
    const result = await request<unknown>(`/bookings/${encodeURIComponent(item.bookingId)}/review`, {
      method: 'POST',
      body: { rating, ...(comment.trim() ? { comment: comment.trim() } : {}) },
    });
    setBusy(false);
    if (!result.ok) {
      setTone('error');
      setMessage(describeError(result.error));
      return;
    }
    setTone('ok');
    setMessage('Thank you. Your review was sent.');
    setOpenId('');
    setComment('');
    setRating(5);
    await load();
    onChanged();
  }

  if (loading) {
    return <Spinner />;
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Heading>Rate your rentals</Heading>
      <Muted>Honest reviews help everyone. You can rate a rental for 30 days after the car is returned.</Muted>
      <View style={{ height: 12 }} />
      <Message text={error} tone="error" />
      <Message text={message} tone={tone} />

      {items.length === 0 ? (
        <Muted>Nothing to rate right now.</Muted>
      ) : (
        items.map((item) => {
          const forRenter = item.direction === 'renter_to_owner';
          const open = openId === item.bookingId;
          return (
            <Card key={item.bookingId}>
              <Text style={{ fontWeight: '700', color: colors.text }}>
                {forRenter ? `${item.carMake} ${item.carModel}` : `Your renter, ${item.otherParty}`}
              </Text>
              <Muted>
                {forRenter ? `Owner: ${item.otherParty}` : `${item.carMake} ${item.carModel}`} · returned {formatDate(item.returnedAt)}
              </Muted>
              {open ? (
                <View style={{ marginTop: 10 }}>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                    {LABELS.map((text, index) => (
                      <Chip key={text} text={text} selected={rating === index + 1} onPress={() => setRating(index + 1)} />
                    ))}
                  </View>
                  <Input label="Comment (optional)" value={comment} onChangeText={setComment} multiline maxLength={1000} style={{ minHeight: 80 }} />
                  <Button title="Send review" loading={busy} onPress={() => void submit(item)} />
                  <Button title="Not now" kind="ghost" onPress={() => setOpenId('')} />
                </View>
              ) : (
                <View style={{ marginTop: 10 }}>
                  <Button title="Rate it" kind="ghost" onPress={() => { setOpenId(item.bookingId); setMessage(''); }} />
                </View>
              )}
            </Card>
          );
        })
      )}
    </ScrollView>
  );
}

// File: mobile/src/screens/ReviewsScreen.tsx
// END OF FILE