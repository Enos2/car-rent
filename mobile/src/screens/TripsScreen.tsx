// Project: Via Nostra
// File: mobile/src/screens/TripsScreen.tsx
// Purpose: A renter's trips of a year in the app: how many trips and days, how many were cancelled
//          or are still under way, what they spent on the finished and cancelled ones (what they
//          paid minus what was refunded), and every trip with its cost (tap one to open it). A year
//          can be picked. The spreadsheet download is on the website.

import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { Chip } from '../chips';
import { formatDate, formatMoney } from '../format';
import { useNav } from '../nav';
import { colors } from '../theme';
import type { BookingStatus } from '../types';
import { Badge, Card, Heading, Message, Muted, Spinner } from '../ui';
import { statusLabel } from './BookingScreen';

type Trips = {
  year: number;
  years: number[];
  summary: {
    trips: number;
    days: number;
    cancelled: number;
    underWay: number;
    spent: Array<{ currency: string; amountMinor: number }>;
  };
  items: Array<{
    id: string;
    startDate: string;
    endDate: string;
    days: number;
    status: BookingStatus;
    carMake: string;
    carModel: string;
    hubCity: string;
    currency: string;
    paidMinor: number;
    refundedMinor: number;
    costMinor: number;
    settled: boolean;
  }>;
};

export default function TripsScreen() {
  const nav = useNav();
  const [year, setYear] = useState<number | null>(null);
  const [data, setData] = useState<Trips | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const result = await request<Trips>(`/account/trips${year ? `?year=${year}` : ''}`);
    if (!result.ok) {
      setError(describeError(result.error));
    } else {
      setError('');
      setData(result.data);
    }
    setRefreshing(false);
  }, [year]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error && !data) {
    return <View style={{ padding: 16 }}><Message text={error} tone="error" /></View>;
  }
  if (!data) {
    return <Spinner />;
  }
  const choices = [...new Set([data.year, ...data.years])].sort((a, b) => b - a);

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
      <Heading>My trips in {data.year}</Heading>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 }}>
        {choices.map((choice) => (
          <Chip key={choice} text={String(choice)} selected={choice === data.year} onPress={() => setYear(choice)} />
        ))}
      </View>
      <View style={{ height: 8 }} />

      <Card>
        <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text }}>
          {data.summary.spent.length > 0 ? data.summary.spent.map((entry) => formatMoney(entry.amountMinor, entry.currency)).join(' / ') : '0.00'}
        </Text>
        <Muted>spent on finished trips</Muted>
        <Muted>
          {data.summary.trips} {data.summary.trips === 1 ? 'trip' : 'trips'} · {data.summary.days} {data.summary.days === 1 ? 'day' : 'days'}
          {data.summary.cancelled > 0 ? ` · ${data.summary.cancelled} cancelled` : ''}
          {data.summary.underWay > 0 ? ` · ${data.summary.underWay} still booked or under way` : ''}
        </Muted>
        <Muted>You can download the year as a spreadsheet on the website (My bookings, then My trips summary).</Muted>
      </Card>

      {data.items.length === 0 ? (
        <Muted>You have no trips in {data.year}.</Muted>
      ) : (
        data.items.map((trip) => {
          const label = statusLabel(trip.status);
          return (
            <Pressable key={trip.id} onPress={() => nav.push({ name: 'booking', id: trip.id })}>
              <Card>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>
                    {trip.carMake} {trip.carModel}
                  </Text>
                  <Badge text={label.text} tone={label.tone} />
                </View>
                <Muted>
                  {formatDate(trip.startDate)} to {formatDate(trip.endDate)} · {trip.days} {trip.days === 1 ? 'day' : 'days'} · {trip.hubCity}
                </Muted>
                <Muted>
                  Paid {formatMoney(trip.paidMinor, trip.currency)} · refunded {formatMoney(trip.refundedMinor, trip.currency)}
                </Muted>
                <Text style={{ color: colors.text, fontWeight: '700', marginTop: 4 }}>
                  {trip.settled ? `Cost ${formatMoney(trip.costMinor, trip.currency)}` : 'Cost not final yet'}
                </Text>
              </Card>
            </Pressable>
          );
        })
      )}
    </ScrollView>
  );
}

// File: mobile/src/screens/TripsScreen.tsx
// END OF FILE