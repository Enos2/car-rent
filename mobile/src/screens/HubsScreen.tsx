// Project: Via Nostra
// File: mobile/src/screens/HubsScreen.tsx
// Purpose: The pick-up hubs in the app, grouped by city: each hub's address, opening hours and how
//          many cars can be rented there right now, with buttons to open it in the phone's maps,
//          to call it and to message it on WhatsApp. It needs no login.

import { useEffect, useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { whatsappChatUrl } from '../phone';
import { colors } from '../theme';
import { Button, Card, Heading, Message, Muted, Spinner } from '../ui';

type Hub = {
  id: string;
  name: string;
  city: string;
  countryCode: string;
  address: string;
  openingHours: string | null;
  contactPhone: string | null;
  liveCars: number;
  mapUrl: string;
};

export default function HubsScreen() {
  const [hubs, setHubs] = useState<Hub[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      const result = await request<{ items: Hub[] }>('/hubs/directory', { auth: false });
      if (!alive) {
        return;
      }
      if (!result.ok) {
        setError(describeError(result.error));
        return;
      }
      setHubs(result.data.items);
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (error) {
    return <View style={{ padding: 16 }}><Message text={error} tone="error" /></View>;
  }
  if (!hubs) {
    return <Spinner />;
  }

  const cities = new Map<string, Hub[]>();
  for (const hub of hubs) {
    const group = cities.get(hub.city) ?? [];
    group.push(hub);
    cities.set(hub.city, group);
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <Heading>Pick-up hubs</Heading>
      <Muted>Every car is collected from and returned to one of our hubs. Bring your ID and come within the opening hours.</Muted>
      <View style={{ height: 8 }} />

      {cities.size === 0 ? <Muted>No hubs are open yet.</Muted> : null}
      {[...cities.entries()].map(([city, group]) => (
        <View key={city}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginVertical: 8 }}>{city}</Text>
          {group.map((hub) => {
            const chat = hub.contactPhone ? whatsappChatUrl(hub.contactPhone) : null;
            return (
              <Card key={hub.id}>
                <Text style={{ fontWeight: '700', color: colors.text }}>{hub.name}</Text>
                <Muted>{hub.address}</Muted>
                <Muted>{hub.openingHours ? `Open ${hub.openingHours}` : 'Opening hours not listed'}</Muted>
                <Muted>
                  {hub.liveCars} {hub.liveCars === 1 ? 'car' : 'cars'} to rent here now
                </Muted>
                <View style={{ height: 8 }} />
                <Button title="Open in Maps" onPress={() => void Linking.openURL(hub.mapUrl)} />
                {hub.contactPhone ? (
                  <Button
                    title={`Call ${hub.contactPhone}`}
                    kind="ghost"
                    onPress={() => void Linking.openURL(`tel:${hub.contactPhone?.replace(/\s+/g, '') ?? ''}`)}
                  />
                ) : null}
                {chat ? <Button title="Message on WhatsApp" kind="ghost" onPress={() => void Linking.openURL(chat)} /> : null}
              </Card>
            );
          })}
        </View>
      ))}
    </ScrollView>
  );
}

// File: mobile/src/screens/HubsScreen.tsx
// END OF FILE