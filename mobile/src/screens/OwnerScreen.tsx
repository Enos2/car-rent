// Project: Via Nostra
// File: mobile/src/screens/OwnerScreen.tsx
// Purpose: The owner's home in the app: what can be withdrawn, a way into the insights,
//          their cars with their status (tap one to manage it, or add a new one), their
//          latest bookings with their own share, a way to message the renter and, once the
//          renter has the car, an earnings statement, and a way into the promotions.
//          Requesting payouts is done on the website.

import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { carStatusLabel } from '../carStatus';
import { WEB_URL } from '../config';
import { formatDate, formatMoney } from '../format';
import { useNav } from '../nav';
import { colors } from '../theme';
import type { OwnerBalance, OwnerBooking, OwnerCar } from '../types';
import { Badge, Button, Card, Heading, Message, Muted, Spinner } from '../ui';
import { CHAT_STATUSES, statusLabel } from './BookingScreen';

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
        <Button title="Earnings and busy days" kind="ghost" onPress={() => nav.push({ name: 'insights' })} />
        <Button title="Request a payout (website)" kind="ghost" onPress={() => void Linking.openURL(`${WEB_URL}/owner/payouts`)} />
      </Card>

      {liveCount > 0 ? (
        <Button title="Promote a car in the feed" onPress={() => nav.push({ name: 'promotions' })} />
      ) : null}

      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginVertical: 8 }}>Your cars</Text>
      <Button title="Add a car" onPress={() => nav.push({ name: 'newCar' })} />
      {cars.length === 0 ? (
        <Muted>You have not added a car yet. Verified owners can add one here.</Muted>
      ) : (
        cars.map((car) => {
          const label = carStatusLabel(car.status);
          return (
            <Pressable key={car.id} onPress={() => nav.push({ name: 'manageCar', id: car.id })}>
              <Card>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text, flex: 1 }}>
                    {car.year} {car.make} {car.model}
                  </Text>
                  <Badge text={label.text} tone={label.tone} />
                </View>
                <Muted>
                  {car.plateNumber} · {formatMoney(car.dailyPriceMinor, car.currency)} / day
                </Muted>
                <Muted>Tap to manage, block dates and renew insurance</Muted>
              </Card>
            </Pressable>
          );
        })
      )}

      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginVertical: 8 }}>Latest bookings</Text>
      {bookings.length === 0 ? (
        <Muted>No bookings yet.</Muted>
      ) : (
        bookings.map((booking) => {
          const label = statusLabel(booking.status);
          const hasStatement = booking.status === 'in_progress' || booking.status === 'completed';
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
              {CHAT_STATUSES.includes(booking.status) ? (
                <View style={{ marginTop: 8 }}>
                  <Button title="Message the renter" kind="ghost" onPress={() => nav.push({ name: 'chat', bookingId: booking.id })} />
                </View>
              ) : null}
              {hasStatement ? (
                <Button
                  title="Earnings statement"
                  kind="ghost"
                  onPress={() => nav.push({ name: 'receipt', bookingId: booking.id, kind: 'owner_statement' })}
                />
              ) : null}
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