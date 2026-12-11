// Project: Via Nostra
// File: mobile/src/screens/FavouritesScreen.tsx
// Purpose: The person's saved cars, newest first. Tapping one opens its page. Only cars
//          that can be booked right now are listed, so a paused or removed car
//          disappears by itself. Pulling the list down refreshes it.

import { useCallback, useEffect, useState } from 'react';
import { FlatList, Image, Pressable, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { API_URL } from '../config';
import { formatMoney } from '../format';
import { useNav } from '../nav';
import { colors } from '../theme';
import type { CarListing } from '../types';
import { Card, Message, Muted, Spinner } from '../ui';

export default function FavouritesScreen() {
  const nav = useNav();
  const [cars, setCars] = useState<CarListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const result = await request<{ items: CarListing[] }>('/favourites?limit=50');
    if (!result.ok) {
      setError(describeError(result.error));
    } else {
      setError('');
      setCars(result.data.items);
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <FlatList
      data={cars}
      keyExtractor={(car) => car.id}
      contentContainerStyle={{ padding: 16 }}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void load();
      }}
      ListHeaderComponent={<Message text={error} tone="error" />}
      ListEmptyComponent={
        loading ? <Spinner /> : <Muted>You have not saved any cars yet. Open a car and tap Save to keep it here.</Muted>
      }
      renderItem={({ item: car }) => (
        <Pressable onPress={() => nav.push({ name: 'car', id: car.id })}>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {car.coverPhotoId ? (
              <Image
                source={{ uri: `${API_URL}/cars/${car.id}/photos/${car.coverPhotoId}` }}
                style={{ height: 150, backgroundColor: colors.border }}
                resizeMode="cover"
              />
            ) : (
              <View style={{ height: 90, backgroundColor: colors.border, alignItems: 'center', justifyContent: 'center' }}>
                <Muted>No photo yet</Muted>
              </View>
            )}
            <View style={{ padding: 14 }}>
              <Text style={{ fontSize: 18, fontWeight: '700', color: colors.text }}>
                {car.year} {car.make} {car.model}
              </Text>
              <Muted>
                {car.hub.city} · {car.seats} seats · {car.transmission} · {car.fuelType}
              </Muted>
              <Text style={{ marginTop: 6, color: colors.text }}>
                <Text style={{ fontWeight: '800' }}>{formatMoney(car.dailyPriceMinor, car.currency)}</Text> / day
              </Text>
            </View>
          </Card>
        </Pressable>
      )}
    />
  );
}

// File: mobile/src/screens/FavouritesScreen.tsx
// END OF FILE