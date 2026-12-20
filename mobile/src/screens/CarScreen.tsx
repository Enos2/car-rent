// Project: Via Nostra
// File: mobile/src/screens/CarScreen.tsx
// Purpose: One car: its photos, facts, average rating and description, a Save button and a Share
//          button (it opens the phone's share sheet, with WhatsApp among the choices), the hub where
//          it is collected (with a button to the hubs' addresses and directions), the owner (their
//          name and rating, with a button to their profile), any weekend price and long-rental
//          discounts the owner offers, a booking box with a calendar that shows the booked days
//          and lets the person tap the pick-up and return days (the dates can still be typed),
//          the price (weekdays and weekend days by their own dates, with the long-rental
//          discount), a button to be told if taken dates free up, and a discount code that can be
//          checked before booking (it shows what it saves), the dates when it is already booked,
//          and the latest reviews. Booking starts a held reservation and opens the booking
//          screen, where the person pays.

import { useEffect, useState } from 'react';
import { Image, ScrollView, Share, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { API_URL, WEB_URL } from '../config';
import { DATE_PATTERN, daysBetween, formatDate, formatMoney } from '../format';
import MonthCalendar from '../MonthCalendar';
import { useNav } from '../nav';
import { rentalPrice, weekendDailyMinor } from '../pricing';
import { Stars } from '../stars';
import { colors } from '../theme';
import type { CarDetail } from '../types';
import { Badge, Button, Card, Heading, Input, Message, Muted, Spinner } from '../ui';

type Blocked = { startDate: string; endDate: string };
type ReviewItem = { id: string; rating: number; comment: string | null; authorFirstName: string; createdAt: string };
type ReviewData = { summary: { average: number | null; count: number }; items: ReviewItem[] };
type OwnerSummary = {
  owner: { id: string; displayName: string; accountType: 'individual' | 'company'; verified: boolean };
  rating: { average: number | null; count: number };
  completedRentals: number;
};
type CodeCheck =
  | { valid: true; discountMinor: number; totalMinor: number }
  | { valid: false; message: string };

// Today as YYYY-MM-DD, in Nairobi (UTC+3).
function todayInNairobi(): string {
  return new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
}

export default function CarScreen({ id, start: initialStart, end: initialEnd }: { id: string; start?: string; end?: string }) {
  const nav = useNav();
  const [detail, setDetail] = useState<CarDetail | null>(null);
  const [blocked, setBlocked] = useState<Blocked[]>([]);
  const [reviews, setReviews] = useState<ReviewData | null>(null);
  const [ownerInfo, setOwnerInfo] = useState<OwnerSummary | null>(null);
  const [tiers, setTiers] = useState({ weeklyPercent: 0, monthlyPercent: 0 });
  const [weekendPercent, setWeekendPercent] = useState(0);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [start, setStart] = useState(initialStart ?? '');
  const [end, setEnd] = useState(initialEnd ?? '');
  const [code, setCode] = useState('');
  const [codeCheck, setCodeCheck] = useState<CodeCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      const [car, availability, reviewList, favourite, longStay, weekend, ownerResult] = await Promise.all([
        request<CarDetail>(`/cars/${encodeURIComponent(id)}`, { auth: false }),
        request<{ blocked: Blocked[] }>(`/cars/${encodeURIComponent(id)}/availability`, { auth: false }),
        request<ReviewData>(`/cars/${encodeURIComponent(id)}/reviews?limit=10`, { auth: false }),
        request<{ favourited: boolean }>(`/cars/${encodeURIComponent(id)}/favourite`),
        request<{ weeklyPercent: number; monthlyPercent: number }>(`/cars/${encodeURIComponent(id)}/long-stay`, { auth: false }),
        request<{ weekendPercent: number }>(`/cars/${encodeURIComponent(id)}/weekend`, { auth: false }),
        request<OwnerSummary>(`/cars/${encodeURIComponent(id)}/owner`, { auth: false }),
      ]);
      if (!alive) {
        return;
      }
      if (!car.ok) {
        setError(describeError(car.error));
        return;
      }
      setDetail(car.data);
      if (availability.ok) {
        setBlocked(availability.data.blocked);
      }
      if (reviewList.ok) {
        setReviews(reviewList.data);
      }
      if (favourite.ok) {
        setSaved(favourite.data.favourited);
      }
      if (longStay.ok) {
        setTiers(longStay.data);
      }
      if (weekend.ok) {
        setWeekendPercent(weekend.data.weekendPercent);
      }
      if (ownerResult.ok) {
        setOwnerInfo(ownerResult.data);
      }
    })();
    return () => {
      alive = false;
    };
  }, [id]);

  if (error) {
    return <View style={{ padding: 16 }}><Message text={error} tone="error" /></View>;
  }
  if (!detail) {
    return <Spinner />;
  }

  const { car, photos } = detail;
  const validDates = DATE_PATTERN.test(start) && DATE_PATTERN.test(end) && end > start;
  const days = validDates ? daysBetween(start, end) : 0;
  const lengthOk = days >= car.minRentalDays && days <= car.maxRentalDays;
  const clash = validDates && blocked.some((range) => range.startDate < end && start < range.endDate);
  const price = rentalPrice(car.dailyPriceMinor, days, tiers, validDates ? start : undefined, weekendPercent);
  const summary = reviews?.summary;
  const typedCode = code.trim().toUpperCase();

  async function toggleSaved() {
    const next = !saved;
    setSaved(next);
    const result = await request<unknown>(`/cars/${encodeURIComponent(id)}/favourite`, {
      method: next ? 'PUT' : 'DELETE',
    });
    if (!result.ok) {
      setSaved(!next);
      setMessage(describeError(result.error));
    }
  }

  // Opens the phone's share sheet (WhatsApp, messages, email...) with the car and a link to it.
  async function shareCar() {
    try {
      await Share.share({
        message: `${car.year} ${car.make} ${car.model}: ${formatMoney(car.dailyPriceMinor, car.currency)} a day, pick up in ${car.hub.city}. ${WEB_URL}/cars/${car.id}`,
      });
    } catch {
      setMessage('Your phone could not open the share menu.');
    }
  }

  // Asks to be told once if the taken dates free up.
  async function notifyMe() {
    setBusy(true);
    setMessage('');
    setNotice('');
    const result = await request<unknown>(`/cars/${encodeURIComponent(id)}/alerts`, {
      method: 'POST',
      body: { startDate: start, endDate: end },
    });
    setBusy(false);
    if (!result.ok) {
      setMessage(describeError(result.error));
      return;
    }
    setNotice('Done. We will tell you as soon as those dates are free.');
  }

  async function checkCode() {
    setChecking(true);
    setCodeCheck(null);
    const result = await request<CodeCheck>('/promo-codes/check', {
      method: 'POST',
      body: { carId: car.id, startDate: start, endDate: end, code: typedCode },
    });
    setChecking(false);
    setCodeCheck(result.ok ? result.data : { valid: false, message: describeError(result.error) });
  }

  async function book() {
    setBusy(true);
    setMessage('');
    const result = await request<{ booking: { id: string } }>('/bookings', {
      method: 'POST',
      body: { carId: car.id, startDate: start, endDate: end, ...(typedCode ? { promoCode: typedCode } : {}) },
    });
    setBusy(false);
    if (!result.ok) {
      setMessage(describeError(result.error));
      return;
    }
    nav.replace({ name: 'booking', id: result.data.booking.id });
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      {photos.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
          {photos.map((photo) => (
            <Image
              key={photo.id}
              source={{ uri: `${API_URL}/cars/${car.id}/photos/${photo.id}` }}
              style={{ width: 300, height: 190, borderRadius: 12, marginRight: 10, backgroundColor: colors.border }}
              resizeMode="cover"
            />
          ))}
        </ScrollView>
      ) : null}

      <Heading>
        {car.year} {car.make} {car.model}
      </Heading>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ flex: 1, marginRight: 8 }}>
          <Button title={saved ? '♥ Saved' : '♡ Save this car'} kind="ghost" onPress={() => void toggleSaved()} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="Share this car" kind="ghost" onPress={() => void shareCar()} />
        </View>
      </View>
      {summary && summary.average !== null ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
          <Stars value={summary.average} />
          <Text style={{ color: colors.muted, marginLeft: 8 }}>
            {summary.average} ({summary.count} {summary.count === 1 ? 'review' : 'reviews'})
          </Text>
        </View>
      ) : null}
      <Muted>
        Pick up and return at {car.hub.name}, {car.hub.city}
      </Muted>
      <Button title="Hub details and directions" kind="ghost" onPress={() => nav.push({ name: 'hubs' })} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 10 }}>
        <Badge text={`${car.seats} seats`} />
        <Badge text={car.transmission} />
        <Badge text={car.fuelType} />
        {ownerInfo ? null : <Badge text={`${car.owner.accountType === 'company' ? 'Company' : 'Owner'}: ${car.owner.displayName}`} tone="ok" />}
      </View>

      {ownerInfo ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>
              {ownerInfo.owner.accountType === 'company' ? 'Company' : 'Owner'}: {ownerInfo.owner.displayName}
            </Text>
            {ownerInfo.owner.verified ? <Badge text="Verified" tone="ok" /> : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
            {ownerInfo.rating.average !== null ? (
              <>
                <Stars value={ownerInfo.rating.average} />
                <Text style={{ color: colors.muted, marginLeft: 8 }}>
                  {ownerInfo.rating.average} ({ownerInfo.rating.count} {ownerInfo.rating.count === 1 ? 'review' : 'reviews'})
                </Text>
              </>
            ) : (
              <Muted>No reviews yet</Muted>
            )}
          </View>
          <Muted>
            {ownerInfo.completedRentals} {ownerInfo.completedRentals === 1 ? 'rental' : 'rentals'} completed
          </Muted>
          <Button title="View the owner's profile" kind="ghost" onPress={() => nav.push({ name: 'ownerProfile', id: ownerInfo.owner.id })} />
        </Card>
      ) : null}

      {car.description ? <Text style={{ color: colors.text, marginBottom: 12 }}>{car.description}</Text> : null}

      <Card>
        <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>
          {formatMoney(car.dailyPriceMinor, car.currency)} <Text style={{ fontSize: 14, fontWeight: '400' }}>/ day</Text>
        </Text>
        <Muted>Refundable deposit {formatMoney(car.depositMinor, car.currency)}</Muted>
        {weekendPercent !== 0 ? (
          <Muted>
            Saturdays and Sundays are {formatMoney(weekendDailyMinor(car.dailyPriceMinor, weekendPercent), car.currency)} a day (
            {weekendPercent > 0 ? `${weekendPercent}% more` : `${-weekendPercent}% less`}).
          </Muted>
        ) : null}
        {tiers.weeklyPercent > 0 || tiers.monthlyPercent > 0 ? (
          <Message
            text={`${tiers.weeklyPercent > 0 ? `Save ${tiers.weeklyPercent}% for 7 days or more. ` : ''}${tiers.monthlyPercent > tiers.weeklyPercent ? `Save ${tiers.monthlyPercent}% for 28 days or more.` : ''}`}
            tone="ok"
          />
        ) : null}
        <View style={{ height: 12 }} />

        <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 4 }}>Pick your dates</Text>
        <MonthCalendar
          ranges={blocked}
          today={todayInNairobi()}
          start={start}
          end={end}
          minDays={car.minRentalDays}
          maxDays={car.maxRentalDays}
          onChange={(nextStart, nextEnd) => {
            setStart(nextStart);
            setEnd(nextEnd);
            setCodeCheck(null);
            setNotice('');
          }}
        />

        <Input
          label="Pick-up date"
          value={start}
          onChangeText={(text) => {
            setStart(text);
            setCodeCheck(null);
            setNotice('');
          }}
          placeholder="2026-12-24"
          autoCorrect={false}
        />
        <Input
          label="Return date"
          value={end}
          onChangeText={(text) => {
            setEnd(text);
            setCodeCheck(null);
            setNotice('');
          }}
          placeholder="2026-12-27"
          autoCorrect={false}
        />
        <Muted>Rent for {car.minRentalDays} to {car.maxRentalDays} days.</Muted>
        <View style={{ height: 10 }} />
        <Input
          label="Discount code (optional)"
          value={code}
          onChangeText={(text) => {
            setCode(text);
            setCodeCheck(null);
          }}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={30}
        />
        {typedCode && validDates && lengthOk && !clash ? (
          <Button title="Check the code" kind="ghost" loading={checking} onPress={() => void checkCode()} />
        ) : null}
        {codeCheck?.valid === false ? <Message text={codeCheck.message} tone="error" /> : null}
        {codeCheck?.valid === true ? (
          <Message
            text={`Code applied: you save ${formatMoney(codeCheck.discountMinor, car.currency)}. Total to pay ${formatMoney(codeCheck.totalMinor, car.currency)}.`}
            tone="ok"
          />
        ) : null}
        <View style={{ height: 10 }} />

        {validDates && clash ? (
          <>
            <Message text="This car is not free on those dates." tone="error" />
            {lengthOk ? <Button title="Notify me if these dates free up" kind="ghost" loading={busy} onPress={() => void notifyMe()} /> : null}
          </>
        ) : null}
        {notice ? <Message text={notice} tone="ok" /> : null}
        {validDates && !lengthOk ? (
          <Message text={`This car can be rented for ${car.minRentalDays} to ${car.maxRentalDays} days.`} tone="info" />
        ) : null}
        {validDates && lengthOk && !clash && codeCheck?.valid !== true ? (
          <Message
            text={`${days} ${days === 1 ? 'day' : 'days'}${price.weekendDays > 0 ? ` (${price.weekendDays} at the weekend price)` : ''}: ${formatMoney(price.grossMinor, car.currency)}${price.discountMinor > 0 ? ` - ${price.percent}% long-rental discount ${formatMoney(price.discountMinor, car.currency)}` : ''} + deposit ${formatMoney(car.depositMinor, car.currency)} = ${formatMoney(price.subtotalMinor + car.depositMinor, car.currency)}`}
            tone="ok"
          />
        ) : null}
        <Message text={message} tone="error" />
        <Button title="Book this car" loading={busy} disabled={!validDates || !lengthOk || clash} onPress={() => void book()} />
        <Muted>You pay on the next screen. The car is held for you while you pay. You must be verified to book (Account, then Verify your identity).</Muted>
        <Button title="My availability alerts" kind="ghost" onPress={() => nav.push({ name: 'alerts' })} />
      </Card>

      {blocked.length > 0 ? (
        <Card>
          <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 6 }}>Already booked</Text>
          {blocked.map((range) => (
            <Muted key={`${range.startDate}-${range.endDate}`}>
              {formatDate(range.startDate)} to {formatDate(range.endDate)}
            </Muted>
          ))}
        </Card>
      ) : null}

      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginVertical: 8 }}>Reviews</Text>
      {!reviews || reviews.items.length === 0 ? (
        <Muted>No reviews yet. Renters can review a car after returning it.</Muted>
      ) : (
        reviews.items.map((review) => (
          <Card key={review.id}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{review.authorFirstName}</Text>
              <Stars value={review.rating} />
            </View>
            {review.comment ? <Text style={{ color: colors.text, marginTop: 4 }}>{review.comment}</Text> : null}
            <Muted>{formatDate(review.createdAt)}</Muted>
          </Card>
        ))
      )}
    </ScrollView>
  );
}

// File: mobile/src/screens/CarScreen.tsx
// END OF FILE