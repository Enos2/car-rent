// Project: Via Nostra
// File: mobile/src/screens/OwnerProfileScreen.tsx
// Purpose: The public profile of an owner in the app: their name (a company's name, or only the
//          first name of a person), whether they are verified, since when they have been a
//          member, their rating from renters, how many rentals they completed, their cars that
//          can be rented now (tap one to open it) and the latest reviews. It shows nothing
//          private.

import { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { API_URL } from '../config';
import { formatDate, formatMoney } from '../format';
import { useNav } from '../nav';
import { Stars } from '../stars';
import { colors } from '../theme';
import { Badge, Card, Heading, Message, Muted, Spinner } from '../ui';

type Profile = {
  owner: { id: string; displayName: string; accountType: 'individual' | 'company'; memberSince: string; verified: boolean };
  rating: { average: number | null; count: number };
  completedRentals: number;
  reviews: Array<{
    id: string;
    rating: number;
    comment: string | null;
    authorFirstName: string;
    createdAt: string;
    carMake: string;
    carModel: string;
  }>;
  cars: Array<{
    id: string;
    make: string;
    model: string;
    year: number;
    currency: string;
    dailyPriceMinor: number;
    city: string;
    coverPhotoId: string | null;
  }>;
};

function memberSince(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export default function OwnerProfileScreen({ id }: { id: string }) {
  const nav = useNav();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      const result = await request<Profile>(`/owners/${encodeURIComponent(id)}?limit=20`, { auth: false });
      if (!alive) {
        return;
      }
      if (!result.ok) {
        setError(describeError(result.error));
        return;
      }
      setProfile(result.data);
    })();
    return () => {
      alive = false;
    };
  }, [id]);

  if (error) {
    return <View style={{ padding: 16 }}><Message text={error} tone="error" /></View>;
  }
  if (!profile) {
    return <Spinner />;
  }
  const { owner, rating, completedRentals, reviews, cars } = profile;

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <Heading>{owner.displayName}</Heading>
      <View style={{ flexDirection: 'row', gap: 6, marginBottom: 6 }}>
        <Badge text={owner.accountType === 'company' ? 'Company' : 'Owner'} />
        {owner.verified ? <Badge text="Verified" tone="ok" /> : null}
      </View>
      <Muted>On Via Nostra since {memberSince(owner.memberSince)}</Muted>
      <View style={{ height: 12 }} />

      <Card>
        {rating.average !== null ? (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Stars value={rating.average} />
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginLeft: 8 }}>{rating.average}</Text>
            <Text style={{ color: colors.muted, marginLeft: 8 }}>
              ({rating.count} {rating.count === 1 ? 'review' : 'reviews'})
            </Text>
          </View>
        ) : (
          <Muted>No reviews yet</Muted>
        )}
        <Muted>
          {completedRentals} {completedRentals === 1 ? 'rental' : 'rentals'} completed
        </Muted>
      </Card>

      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginVertical: 8 }}>Cars</Text>
      {cars.length === 0 ? (
        <Muted>This owner has no cars available right now.</Muted>
      ) : (
        cars.map((car) => (
          <Pressable key={car.id} onPress={() => nav.push({ name: 'car', id: car.id })}>
            <Card>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                {car.coverPhotoId ? (
                  <Image
                    source={{ uri: `${API_URL}/cars/${car.id}/photos/${car.coverPhotoId}` }}
                    style={{ width: 90, height: 64, borderRadius: 8, marginRight: 12, backgroundColor: colors.border }}
                    resizeMode="cover"
                  />
                ) : null}
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '700', color: colors.text }}>
                    {car.year} {car.make} {car.model}
                  </Text>
                  <Muted>{car.city}</Muted>
                </View>
                <Text style={{ fontWeight: '700', color: colors.text }}>{formatMoney(car.dailyPriceMinor, car.currency)}</Text>
              </View>
            </Card>
          </Pressable>
        ))
      )}

      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginVertical: 8 }}>What renters say</Text>
      {reviews.length === 0 ? (
        <Muted>No reviews yet.</Muted>
      ) : (
        reviews.map((review) => (
          <Card key={review.id}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{review.authorFirstName}</Text>
              <Stars value={review.rating} />
            </View>
            <Muted>
              {review.carMake} {review.carModel}
            </Muted>
            {review.comment ? <Text style={{ color: colors.text, marginTop: 4 }}>{review.comment}</Text> : null}
            <Muted>{formatDate(review.createdAt)}</Muted>
          </Card>
        ))
      )}
    </ScrollView>
  );
}

// File: mobile/src/screens/OwnerProfileScreen.tsx
// END OF FILE