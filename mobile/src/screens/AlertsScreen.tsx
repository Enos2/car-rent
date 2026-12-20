// Project: Via Nostra
// File: mobile/src/screens/AlertsScreen.tsx
// Purpose: The renter's availability alerts in the app: the cars they asked to be told about and the
//          dates, which ones are still waiting and which ones came true (tap to open the car with
//          the dates filled in), and a button to remove each one.

import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { formatDate } from '../format';
import { useNav } from '../nav';
import { colors } from '../theme';
import { Badge, Button, Card, Heading, Message, Muted, Spinner } from '../ui';

type Alert = {
  id: string;
  carId: string;
  carMake: string;
  carModel: string;
  startDate: string;
  endDate: string;
  notifiedAt: string | null;
};

export default function AlertsScreen() {
  const nav = useNav();
  const [items, setItems] = useState<Alert[] | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const result = await request<{ items: Alert[] }>('/alerts');
    if (!result.ok) {
      setError(describeError(result.error));
    } else {
      setError('');
      setItems(result.data.items);
    }
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function remove(id: string) {
    const result = await request<unknown>(`/alerts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!result.ok) {
      setError(describeError(result.error));
      return;
    }
    await load();
  }

  if (error && !items) {
    return <View style={{ padding: 16 }}><Message text={error} tone="error" /></View>;
  }
  if (!items) {
    return <Spinner />;
  }

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16 }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void load();
          }}
        />
      }
    >
      <Heading>Availability alerts</Heading>
      <Muted>
        When a car you want is taken on your dates, we tell you once if the dates free up (a cancellation, an unpaid booking
        that expired, or the owner opening the dates again).
      </Muted>
      <View style={{ height: 12 }} />
      <Message text={error} tone="error" />

      {items.length === 0 ? (
        <Muted>You have no alerts. Open a car that is booked on your dates and use &quot;Notify me if these dates free up&quot;.</Muted>
      ) : (
        items.map((alert) => (
          <Card key={alert.id}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>
                {alert.carMake} {alert.carModel}
              </Text>
              <Badge text={alert.notifiedAt ? 'Free now' : 'Waiting'} tone={alert.notifiedAt ? 'ok' : 'warn'} />
            </View>
            <Muted>
              {formatDate(alert.startDate)} to {formatDate(alert.endDate)}
            </Muted>
            <View style={{ height: 8 }} />
            {alert.notifiedAt ? (
              <Button
                title="Book it"
                onPress={() => nav.push({ name: 'car', id: alert.carId, start: alert.startDate, end: alert.endDate })}
              />
            ) : null}
            <Button title="Remove" kind="ghost" onPress={() => void remove(alert.id)} />
          </Card>
        ))
      )}
    </ScrollView>
  );
}

// File: mobile/src/screens/AlertsScreen.tsx
// END OF FILE