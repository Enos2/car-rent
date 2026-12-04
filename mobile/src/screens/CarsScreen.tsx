// Project: Via Nostra
// File: mobile/src/screens/CarsScreen.tsx
// Purpose: Browse the live cars. A person can search by city and by pick-up and return
//          dates (YYYY-MM-DD); with dates, only cars free on those dates are shown, with
//          the price for the whole period.

import { useCallback, useEffect, useState } from 'react';
import { FlatList, Image, Pressable, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { API_URL } from '../config';
import { DATE_PATTERN, formatMoney } from '../format';
import { useNav } from '../nav';
import { colors } from '../theme';
import type { CarListing, CarSearch } from '../types';
import { Button, Card, Input, Message, Muted, Spinner } from '../ui';

export default function CarsScreen() {
  const nav = useNav();
  const [city, setCity] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [cars, setCars] = useState<CarListing[]>([]);
  const [period, setPeriod] = useState<CarSearch['period']>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');

  const search = useCallback(async () => {
    const hasStart = start.trim() !== '';
    const hasEnd = end.trim() !== '';
    if (hasStart !== hasEnd) {
      setMessage('Enter both a pick-up and a return date, or neither.');
      return;
    }
    if (hasStart && (!DATE_PATTERN.test(start.trim()) || !DATE_PATTERN.test(end.trim()))) {
      setMessage('Write dates like 2026-12-24.');
      return;
    }

    setLoading(true);
    setMessage('');
    let path = '/cars?limit=30&sort=newest';
    if (city.trim()) {
      path += `&city=${encodeURIComponent(city.trim())}`;
    }
    if (hasStart) {
      path += `&startDate=${start.trim()}&endDate=${end.trim()}`;
    }
    const result = await request<CarSearch>(path, { auth: false });
    setLoading(false);
    if (!result.ok) {
      setMessage(describeError(result.error));
      return;
    }
    setCars(result.data.items);
    setPeriod(result.data.period);
  }, [city, start, end]);

  useEffect(() => {
    void search();
    // Only the first search runs by itself; the others wait for the button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const header = (
    <Card>
      <Input label="City" value={city} onChangeText={setCity} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Input label="Pick-up" value={start} onChangeText={setStart} placeholder="2026-12-24" autoCorrect={false} />
        </View>
        <View style={{ flex: 1 }}>
          <Input label="Return" value={end} onChangeText={setEnd} placeholder="2026-12-27" autoCorrect={false} />
        </View>
      </View>
      <Button title="Search cars" onPress={() => void search()} />
      <Message text={message} tone="error" />
      {period ? (
        <Muted>
          Free for {period.days} {period.days === 1 ? 'day' : 'days'}. Prices are for the whole period.
        </Muted>
      ) : null}
    </Card>
  );

  return (
    <FlatList
      data={cars}
      keyExtractor={(car) => car.id}
      contentContainerStyle={{ padding: 16 }}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={header}
      ListEmptyComponent={
        loading ? <Spinner /> : <Muted>{period ? 'No cars are free on those dates.' : 'No cars match your search.'}</Muted>
      }
      renderItem={({ item: car }) => (
        <Pressable
          onPress={() =>
            nav.push({ name: 'car', id: car.id, ...(period ? { start: period.startDate, end: period.endDate } : {}) })
          }
        >
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {car.coverPhotoId ? (
              <Image
                source={{ uri: `${API_URL}/cars/${car.id}/photos/${car.coverPhotoId}` }}
                style={{ height: 160, backgroundColor: colors.border }}
                resizeMode="cover"
              />
            ) : (
              <View style={{ height: 100, backgroundColor: colors.border, alignItems: 'center', justifyContent: 'center' }}>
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
              {car.pricing ? (
                <Muted>
                  {car.pricing.days} {car.pricing.days === 1 ? 'day' : 'days'}: {formatMoney(car.pricing.subtotalMinor, car.currency)}
                  {' '}+ refundable deposit {formatMoney(car.pricing.depositMinor, car.currency)}
                </Muted>
              ) : null}
            </View>
          </Card>
        </Pressable>
      )}
    />
  );
}

// File: mobile/src/screens/CarsScreen.tsx
// END OF FILE