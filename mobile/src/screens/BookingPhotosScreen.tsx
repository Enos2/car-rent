// Project: Via Nostra
// File: mobile/src/screens/BookingPhotosScreen.tsx
// Purpose: The condition photos of a booking for the renter and the owner: what the car
//          looked like when it was handed over and when it came back, taken by the hub's
//          staff. Tapping a photo shows it larger. They are the evidence to point to if
//          there is a disagreement about damage.

import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { authHeaders, describeError, request } from '../api';
import { API_URL } from '../config';
import { formatDateTime } from '../format';
import { useNav } from '../nav';
import { colors } from '../theme';
import { Button, Heading, Message, Muted, Spinner } from '../ui';

type Photo = { id: string; stage: 'handover' | 'return'; createdAt: string };

export default function BookingPhotosScreen({ bookingId }: { bookingId: string }) {
  const nav = useNav();
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Photo | null>(null);

  const load = useCallback(async () => {
    const result = await request<{ items: Photo[] }>(`/bookings/${encodeURIComponent(bookingId)}/photos`);
    if (!result.ok) {
      setError(describeError(result.error));
      return;
    }
    setError('');
    setPhotos(result.data.items);
  }, [bookingId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error && !photos) {
    return <View style={{ padding: 16 }}><Message text={error} tone="error" /></View>;
  }
  if (!photos) {
    return <Spinner />;
  }

  const uri = (photo: Photo) => `${API_URL}/bookings/${encodeURIComponent(bookingId)}/photos/${photo.id}`;

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <Heading>Condition photos</Heading>
      <Muted>The hub&apos;s staff photograph the car when it is handed over and when it comes back.</Muted>
      <View style={{ height: 12 }} />

      {selected ? (
        <View style={{ marginBottom: 12 }}>
          <Image
            source={{ uri: uri(selected), headers: authHeaders() }}
            style={{ width: '100%', height: 260, borderRadius: 12, backgroundColor: colors.border }}
            resizeMode="contain"
          />
          <Muted>{formatDateTime(selected.createdAt)}</Muted>
          <Button title="Close" kind="ghost" onPress={() => setSelected(null)} />
        </View>
      ) : null}

      {(['handover', 'return'] as const).map((stage) => {
        const items = photos.filter((photo) => photo.stage === stage);
        return (
          <View key={stage} style={{ marginBottom: 16 }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginBottom: 8 }}>
              {stage === 'handover' ? 'When the car was handed over' : 'When the car came back'}
            </Text>
            {items.length === 0 ? (
              <Muted>{stage === 'handover' ? 'No photos have been added yet.' : 'No return photos have been added yet.'}</Muted>
            ) : (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {items.map((photo) => (
                  <Pressable key={photo.id} onPress={() => setSelected(photo)} style={{ marginRight: 10, marginBottom: 10 }}>
                    <Image
                      source={{ uri: uri(photo), headers: authHeaders() }}
                      style={{ width: 150, height: 110, borderRadius: 10, backgroundColor: colors.border }}
                      resizeMode="cover"
                    />
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        );
      })}

      <Button title="Report a problem" kind="ghost" onPress={() => nav.push({ name: 'newDispute', bookingId })} />
    </ScrollView>
  );
}

// File: mobile/src/screens/BookingPhotosScreen.tsx
// END OF FILE