// Project: Via Nostra
// File: mobile/src/screens/InsightsScreen.tsx
// Purpose: The owner's insights: what they earned and how many rentals they had in each of
//          the last months (as bars), the totals, and for each car its rentals, its
//          earnings and how busy it was over the last 90 days. A person who earns in more
//          than one currency can switch between them.

import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { carStatusLabel } from '../carStatus';
import { Chip } from '../chips';
import { formatMoney } from '../format';
import { colors } from '../theme';
import { Badge, Card, Heading, Message, Muted, Spinner } from '../ui';

type Insights = {
  currency: string;
  currencies: string[];
  windowDays: number;
  months: Array<{ month: string; earnedMinor: number; bookings: number }>;
  totals: { earnedMinor: number; bookings: number };
  cars: Array<{
    id: string;
    make: string;
    model: string;
    plate: string;
    status: string;
    bookings: number;
    earnedMinor: number;
    rentedDays: number;
    occupancyPercent: number;
  }>;
};

function monthLabel(month: string): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
}

export default function InsightsScreen() {
  const [data, setData] = useState<Insights | null>(null);
  const [currency, setCurrency] = useState('');
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const result = await request<Insights>(`/owner/insights?months=6${currency ? `&currency=${currency}` : ''}`);
    if (!result.ok) {
      setError(describeError(result.error));
    } else {
      setError('');
      setData(result.data);
    }
    setRefreshing(false);
  }, [currency]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error && !data) {
    return <View style={{ padding: 16 }}><Message text={error} tone="error" /></View>;
  }
  if (!data) {
    return <Spinner />;
  }

  const maxEarned = Math.max(1, ...data.months.map((row) => row.earnedMinor));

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
      <Heading>Insights</Heading>
      <Muted>The last 6 months, after Via Nostra&apos;s commission.</Muted>
      {data.currencies.length > 1 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 }}>
          {data.currencies.map((code) => (
            <Chip key={code} text={code} selected={code === data.currency} onPress={() => setCurrency(code)} />
          ))}
        </View>
      ) : null}
      <View style={{ height: 12 }} />

      <Card>
        <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text }}>
          {formatMoney(data.totals.earnedMinor, data.currency)}
        </Text>
        <Muted>
          earned from {data.totals.bookings} paid {data.totals.bookings === 1 ? 'rental' : 'rentals'}
          {data.totals.bookings > 0
            ? ` · ${formatMoney(Math.round(data.totals.earnedMinor / data.totals.bookings), data.currency)} on average`
            : ''}
        </Muted>
      </Card>

      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginVertical: 8 }}>By month</Text>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 140 }}>
          {data.months.map((row) => (
            <View key={row.month} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
              <View
                style={{
                  width: '60%',
                  height: `${Math.max(2, (row.earnedMinor / maxEarned) * 80)}%`,
                  backgroundColor: colors.primary,
                  borderTopLeftRadius: 4,
                  borderTopRightRadius: 4,
                }}
              />
              <Text style={{ color: colors.muted, fontSize: 11, marginTop: 4 }}>{monthLabel(row.month)}</Text>
              <Text style={{ color: colors.muted, fontSize: 10 }}>{row.bookings}</Text>
            </View>
          ))}
        </View>
        <Muted>The small number under each month is the rentals paid in it.</Muted>
      </Card>

      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginVertical: 8 }}>Your cars</Text>
      {data.cars.length === 0 ? (
        <Muted>You have no cars yet.</Muted>
      ) : (
        data.cars.map((car) => {
          const label = carStatusLabel(car.status);
          return (
            <Card key={car.id}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text, flex: 1 }}>
                  {car.make} {car.model}
                </Text>
                <Badge text={label.text} tone={label.tone} />
              </View>
              <Muted>{car.plate}</Muted>
              <Text style={{ color: colors.text, marginTop: 6 }}>
                {car.bookings} {car.bookings === 1 ? 'rental' : 'rentals'} · {formatMoney(car.earnedMinor, data.currency)}
              </Text>
              <View style={{ height: 8, backgroundColor: colors.border, borderRadius: 4, marginTop: 8, overflow: 'hidden' }}>
                <View style={{ width: `${car.occupancyPercent}%`, height: 8, backgroundColor: colors.primary }} />
              </View>
              <Muted>
                Busy {car.occupancyPercent}% of the last {data.windowDays} days ({car.rentedDays} days)
              </Muted>
            </Card>
          );
        })
      )}
    </ScrollView>
  );
}

// File: mobile/src/screens/InsightsScreen.tsx
// END OF FILE