// Project: Via Nostra
// File: mobile/src/screens/PromotionsScreen.tsx
// Purpose: Where an owner promotes a live car in the home feed: pick the car and how long,
//          write a headline and a short message, and see their promotions with their
//          status, ending one early if they wish. The rules are checked by the API (at
//          most 3 active, one per car, honest text).

import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { formatDateTime } from '../format';
import { colors } from '../theme';
import type { OwnerCar, Promotion, PromotionStatus } from '../types';
import { Badge, Button, Card, Heading, Input, Message, Muted, Spinner } from '../ui';

const DAYS = [3, 7, 14, 30];

const STATUS: Record<PromotionStatus, { text: string; tone: 'neutral' | 'ok' | 'warn' | 'bad' }> = {
  active: { text: 'Showing in the feed', tone: 'ok' },
  expired: { text: 'Ended', tone: 'neutral' },
  removed: { text: 'Removed', tone: 'neutral' },
  hidden: { text: 'Removed by our team', tone: 'bad' },
};

function Chip({ text, selected, onPress }: { text: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={{
        borderWidth: 1,
        borderColor: selected ? colors.primary : colors.border,
        backgroundColor: selected ? colors.primary : colors.surface,
        borderRadius: 999,
        paddingHorizontal: 14,
        paddingVertical: 8,
        marginRight: 8,
        marginBottom: 8,
      }}
    >
      <Text style={{ color: selected ? '#ffffff' : colors.text, fontWeight: '600' }}>{text}</Text>
    </Pressable>
  );
}

export default function PromotionsScreen() {
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [liveCars, setLiveCars] = useState<OwnerCar[]>([]);
  const [loading, setLoading] = useState(true);
  const [carId, setCarId] = useState('');
  const [days, setDays] = useState(7);
  const [headline, setHeadline] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [tone, setTone] = useState<'ok' | 'error' | 'info'>('info');

  const load = useCallback(async () => {
    const [mine, cars] = await Promise.all([
      request<{ items: Promotion[] }>('/promotions/mine'),
      request<{ items: OwnerCar[] }>('/cars/mine'),
    ]);
    if (mine.ok) {
      setPromotions(mine.data.items);
    }
    if (cars.ok) {
      const live = cars.data.items.filter((car) => car.status === 'live');
      setLiveCars(live);
      setCarId((current) => (live.some((car) => car.id === current) ? current : (live[0]?.id ?? '')));
    }
    if (!mine.ok || !cars.ok) {
      setTone('error');
      setMessage(describeError(!mine.ok ? mine.error : !cars.ok ? cars.error : { status: 0, message: '' }));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function create() {
    setBusy(true);
    setMessage('');
    const result = await request<unknown>('/promotions', {
      method: 'POST',
      body: { carId, headline: headline.trim(), days, ...(body.trim() ? { body: body.trim() } : {}) },
    });
    setBusy(false);
    if (!result.ok) {
      setTone('error');
      setMessage(describeError(result.error));
      return;
    }
    setTone('ok');
    setMessage('Your promotion is live in the feed.');
    setHeadline('');
    setBody('');
    await load();
  }

  async function end(id: string) {
    setBusy(true);
    setMessage('');
    const result = await request<unknown>(`/promotions/${encodeURIComponent(id)}/remove`, { method: 'POST' });
    setBusy(false);
    setTone(result.ok ? 'ok' : 'error');
    setMessage(result.ok ? 'The promotion was removed from the feed.' : describeError(result.error));
    await load();
  }

  if (loading) {
    return <Spinner />;
  }

  const activeCount = promotions.filter((promotion) => promotion.effectiveStatus === 'active').length;
  const canCreate = carId !== '' && headline.trim().length >= 5 && activeCount < 3;

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Heading>Promotions</Heading>
      <Muted>
        Promote a live car in the home feed to get more bookings. You can have 3 active promotions, one per car. Be honest: our team removes misleading ones.
      </Muted>
      <View style={{ height: 12 }} />
      <Message text={message} tone={tone} />

      {liveCars.length === 0 ? (
        <Message text="You need a live car to promote. A car goes live after its documents are approved and it passes the hub inspection." tone="info" />
      ) : (
        <Card>
          <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 8 }}>Which car?</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {liveCars.map((car) => (
              <Chip
                key={car.id}
                text={`${car.make} ${car.model}`}
                selected={car.id === carId}
                onPress={() => setCarId(car.id)}
              />
            ))}
          </View>

          <Text style={{ fontWeight: '700', color: colors.text, marginVertical: 8 }}>For how long?</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {DAYS.map((count) => (
              <Chip key={count} text={`${count} days`} selected={count === days} onPress={() => setDays(count)} />
            ))}
          </View>

          <Input label="Headline" value={headline} onChangeText={setHeadline} maxLength={100} placeholder="Weekend getaway, ready to go" />
          <Input label="Message (optional)" value={body} onChangeText={setBody} maxLength={500} multiline style={{ minHeight: 80 }} />
          <Button title="Promote" loading={busy} disabled={!canCreate} onPress={() => void create()} />
          {activeCount >= 3 ? <Muted>You have 3 active promotions. End one first.</Muted> : null}
        </Card>
      )}

      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginVertical: 8 }}>Your promotions</Text>
      {promotions.length === 0 ? (
        <Muted>You have not promoted a car yet.</Muted>
      ) : (
        promotions.map((promotion) => {
          const label = STATUS[promotion.effectiveStatus];
          return (
            <Card key={promotion.id}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>{promotion.headline}</Text>
                <Badge text={label.text} tone={label.tone} />
              </View>
              <Muted>
                {promotion.carMake} {promotion.carModel} · ends {formatDateTime(promotion.expiresAt)}
              </Muted>
              {promotion.hiddenReason ? <Muted>Removed by our team: {promotion.hiddenReason}</Muted> : null}
              {promotion.effectiveStatus === 'active' ? (
                <View style={{ marginTop: 10 }}>
                  <Button title="End promotion" kind="ghost" disabled={busy} onPress={() => void end(promotion.id)} />
                </View>
              ) : null}
            </Card>
          );
        })
      )}
    </ScrollView>
  );
}

// File: mobile/src/screens/PromotionsScreen.tsx
// END OF FILE