// Project: Via Nostra
// File: mobile/src/screens/DisputesScreen.tsx
// Purpose: The disputes a person is part of, newest first, each with its status and the
//          number of messages. Tapping one opens it, and a button opens a new dispute.

import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { categoryLabel, disputeStatus } from '../disputeLabels';
import { formatDate } from '../format';
import { useNav } from '../nav';
import { colors } from '../theme';
import { Badge, Button, Card, Message, Muted, Spinner } from '../ui';

type Item = {
  id: string;
  category: string;
  status: string;
  carMake: string;
  carModel: string;
  startDate: string;
  endDate: string;
  messageCount: number;
  myRole: 'renter' | 'owner';
  otherPartyName: string;
};

export default function DisputesScreen() {
  const nav = useNav();
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const result = await request<{ items: Item[] }>('/disputes/mine?limit=50');
    if (!result.ok) {
      setError(describeError(result.error));
    } else {
      setError('');
      setItems(result.data.items);
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <FlatList
      data={items}
      keyExtractor={(item) => item.id}
      contentContainerStyle={{ padding: 16 }}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void load();
      }}
      ListHeaderComponent={
        <View>
          <Message text={error} tone="error" />
          <Button title="Open a dispute" onPress={() => nav.push({ name: 'newDispute' })} />
        </View>
      }
      ListEmptyComponent={loading ? <Spinner /> : <Muted>You have no disputes. That is good news.</Muted>}
      renderItem={({ item }) => {
        const status = disputeStatus(item.status);
        return (
          <Pressable onPress={() => nav.push({ name: 'dispute', id: item.id })}>
            <Card>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text, flex: 1 }}>
                  {categoryLabel(item.category)}: {item.carMake} {item.carModel}
                </Text>
                <Badge text={status.text} tone={status.tone} />
              </View>
              <Muted>
                {formatDate(item.startDate)} to {formatDate(item.endDate)} · with {item.otherPartyName}
              </Muted>
              <Muted>
                {item.messageCount} {item.messageCount === 1 ? 'message' : 'messages'}
              </Muted>
            </Card>
          </Pressable>
        );
      }}
    />
  );
}

// File: mobile/src/screens/DisputesScreen.tsx
// END OF FILE