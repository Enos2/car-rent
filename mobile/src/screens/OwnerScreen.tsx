// Project: Via Nostra
// File: mobile/src/screens/OwnerScreen.tsx
// Purpose: The owner's home in the app: what can be withdrawn, their cars with their
//          status, their latest bookings with their own share, and a way into the
//          promotions. Adding cars and requesting payouts are done on the website.

import { useCallback, useEffect, useState } from 'react';
import { Linking, RefreshControl, ScrollView, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { WEB_URL } from '../config';
import { formatDate, formatMoney } from '../format';
import { useNav } from '../nav';
import { colors } from '../theme';
import type { OwnerBalance, OwnerBooking, OwnerCar } from '../types';
import { Badge, Button, Card, Heading, Message, Muted, Spinner } from '../ui';
import { statusLabel } from './BookingScreen';

const CAR_STATUS: Record<string, { text: string; tone: 'neutral' | 'ok' | 'warn' | 'bad' }> = {
  draft: { text: 'Draft', tone: 'neutral' },
  submitted: { text: 'Being reviewed', tone: 'warn' },
  awaiting_dropoff: { text: 'Bring it to the hub', tone: 'warn' },
  live: { text: 'Live', tone: 'ok' },
  paused: { text: 'Paused', tone: 'neutral' },
  suspended: { text: 'Suspended', tone: 'bad' },
  retired: { text: 'Retired', tone: 'neutral' },
};

export default function OwnerScreen() {
  const nav = useNav();
  const [cars, setCars] = useState<OwnerCar[]>([]);
  const [balances, setBalances] = useState<OwnerBalance[]>([]);
  const [bookings, setBookings] = useState<OwnerBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const [carResult, balanceResult, bookingResult] = await Promise.all([
      request<{ items: OwnerCar[] }>('/cars/mine'),
      request<{ balances: OwnerBalance[] }>('/payouts/balance'),
      request<{ items: OwnerBooking[] }>('/bookings/owner?limit=5'),
    ]);
    const failed = [carResult, balanceResult, bookingResult].find((result) => !result.ok);
    setError(failed && !failed.ok ? describeError(failed.error) : '');
    if (carResult.ok) {
      setCars(carResult.data.items);
    }
    if (balanceResult.ok) {
      setBalances(balanceResult.data.balances);
    }
    if (bookingResult.ok) {
      setBookings(bookingResult.data.items);
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return <Spinner />;
  }

  const liveCount = cars.filter((car) => car.status === 'live').length;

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
      <Heading>Owner</Heading>
      <Message text={error} tone="error" />

      <Card>
        <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 6 }}>Your earnings</Text>
        {balances.length === 0 ? (
          <Muted>Nothing to withdraw yet. Your share appears here after a renter confirms they have the car.</Muted>
        ) : (
          balances.map((balance) => (
            <View key={balance.currency} style={{ marginBottom: 4 }}>
              <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text }}>
                {formatMoney(balance.availableMinor, balance.currency)}
              </Text>
              <Muted>
                available to withdraw
                {balance.pendingPayoutMinor > 0
                  ? ` · ${formatMoney(balance.pendingPayoutMinor, balance.currency)} waiting to be paid out`
                  : ''}
              </Muted>
            </View>
          ))
        )}
        <View style={{ height: 8 }} />
        <Button title="Request a payout (website)" kind="ghost" onPress={() => void Linking.openURL(`${WEB_URL}/owner/payouts`)} />
      </Card>

      {liveCount > 0 ? (
        <Button title="Promote a car in the feed" onPress={() => nav.push({ name: 'promotions' })} />
      ) : null}

      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginVertical: 8 }}>Your cars</Text>
      {cars.length === 0 ? (
        <Card>
          <Muted>You have not added a car yet.</Muted>
          <View style={{ height: 8 }} />
          <Button title="Add a car (website)" kind="ghost" onPress={() => void Linking.openURL(`${WEB_URL}/owner/cars/new`)} />
        </Card>
      ) : (
        cars.map((car) => {
          const label = CAR_STATUS[car.status] ?? { text: car.status, tone: 'neutral' as const };
          return (
            <Card key={car.id}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text, flex: 1 }}>
                  {car.year} {car.make} {car.model}
                </Text>
                <Badge text={label.text} tone={label.tone} />
              </View>
              <Muted>
                {car.plateNumber} · {formatMoney(car.dailyPriceMinor, car.currency)} / day
              </Muted>
            </Card>
          );
        })
      )}

      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginVertical: 8 }}>Latest bookings</Text>
      {bookings.length === 0 ? (
        <Muted>No bookings yet.</Muted>
      ) : (
        bookings.map((booking) => {
          const label = statusLabel(booking.status);
          return (
            <Card key={booking.id}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text, flex: 1 }}>
                  {booking.carMake} {booking.carModel}
                </Text>
                <Badge text={label.text} tone={label.tone} />
              </View>
              <Muted>
                {booking.renterFirstName} · {formatDate(booking.startDate)} to {formatDate(booking.endDate)}
              </Muted>
              <Muted>Your share {formatMoney(booking.ownerShareMinor, booking.currency)}</Muted>
            </Card>
          );
        })
      )}

      <View style={{ height: 8 }} />
      <Button title="More owner tools (website)" kind="ghost" onPress={() => void Linking.openURL(`${WEB_URL}/owner`)} />
    </ScrollView>
  );
}

// File: mobile/src/screens/OwnerScreen.tsx
// END OF FILE