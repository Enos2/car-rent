// Project: Via Nostra
// File: mobile/src/screens/BookingsScreen.tsx
// Purpose: The person's bookings, newest first, each with its status, with buttons to the summary of
//          their trips and to their availability alerts. Tapping a booking opens it, where they pay,
//          confirm receipt, extend or cancel.

import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { formatDate, formatMoney } from '../format';
import { useNav } from '../nav';
import { colors } from '../theme';
import type { BookingItem } from '../types';
import { Badge, Button, Card, Message, Muted, Spinner } from '../ui';
import { statusLabel } from './BookingScreen';

export default function BookingsScreen() {
  const nav = useNav();
  const [items, setItems] = useState<BookingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const result = await request<{ items: BookingItem[] }>('/bookings/mine?limit=50');
    if (!result.ok) {
      setError(describeError(result.error));
    } else {
      setError('');
      setItems(result.data.items);
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <FlatList
      data={items}
      keyExtractor={(item) => item.id}
      contentContainerStyle={{ padding: 16 }}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void load();
      }}
      ListHeaderComponent={
        <View>
          <Message text={error} tone="error" />
          <Button title="My trips summary" kind="ghost" onPress={() => nav.push({ name: 'trips' })} />
          <Button title="My availability alerts" kind="ghost" onPress={() => nav.push({ name: 'alerts' })} />
          <View style={{ height: 8 }} />
        </View>
      }
      ListEmptyComponent={loading ? <Spinner /> : <Muted>You have no bookings yet. Browse cars to book one.</Muted>}
      renderItem={({ item }) => {
        const label = statusLabel(item.status);
        return (
          <Pressable onPress={() => nav.push({ name: 'booking', id: item.id })}>
            <Card>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text, flex: 1 }}>
                  {item.carMake} {item.carModel}
                </Text>
                <Badge text={label.text} tone={label.tone} />
              </View>
              <Muted>
                {formatDate(item.startDate)} to {formatDate(item.endDate)} ({item.days} {item.days === 1 ? 'day' : 'days'})
              </Muted>
              <Muted>{formatMoney(item.subtotalMinor + item.depositMinor, item.currency)}</Muted>
            </Card>
          </Pressable>
        );
      }}
    />
  );
}

// File: mobile/src/screens/BookingsScreen.tsx
// END OF FILE