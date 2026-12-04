// Project: Via Nostra
// File: mobile/src/screens/NotificationsScreen.tsx
// Purpose: The notification inbox: everything that happened to the person's bookings,
//          cars, payouts and account, newest first, with unread ones highlighted. Tapping
//          one marks it as read and opens the screen it is about. A button marks them
//          all as read, and pulling the list down refreshes it.

import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { formatDateTime } from '../format';
import { useNav } from '../nav';
import { linkToRoute } from '../push';
import { colors } from '../theme';
import { Button, Card, Message, Muted, Spinner } from '../ui';

type NotificationItem = {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
};

export default function NotificationsScreen({ onChanged }: { onChanged: () => void }) {
  const nav = useNav();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const result = await request<{ items: NotificationItem[] }>('/notifications?limit=50');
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

  async function open(item: NotificationItem) {
    if (!item.readAt) {
      const marked = await request<unknown>(`/notifications/${encodeURIComponent(item.id)}/read`, {
        method: 'POST',
      });
      if (marked.ok) {
        setItems((current) =>
          current.map((entry) => (entry.id === item.id ? { ...entry, readAt: new Date().toISOString() } : entry)),
        );
        onChanged();
      }
    }
    const target = item.link ? linkToRoute(item.link) : null;
    if (target) {
      nav.push(target);
    }
  }

  async function markAll() {
    setBusy(true);
    const result = await request<unknown>('/notifications/read-all', { method: 'POST' });
    setBusy(false);
    if (!result.ok) {
      setError(describeError(result.error));
      return;
    }
    await load();
    onChanged();
  }

  const unread = items.filter((item) => !item.readAt).length;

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
          {unread > 0 ? (
            <Button title={`Mark all as read (${unread})`} kind="ghost" loading={busy} onPress={() => void markAll()} />
          ) : null}
        </View>
      }
      ListEmptyComponent={
        loading ? (
          <Spinner />
        ) : (
          <Muted>Nothing yet. We will tell you here when something happens with your bookings, cars and account.</Muted>
        )
      }
      renderItem={({ item }) => (
        <Pressable onPress={() => void open(item)}>
          <Card
            style={
              item.readAt
                ? undefined
                : { borderColor: colors.primary, borderLeftWidth: 4, backgroundColor: '#f2f7ff' }
            }
          >
            <Text style={{ fontSize: 16, fontWeight: item.readAt ? '600' : '800', color: colors.text }}>
              {item.title}
            </Text>
            <Text style={{ color: colors.text, marginVertical: 4 }}>{item.body}</Text>
            <Muted>{formatDateTime(item.createdAt)}</Muted>
          </Card>
        </Pressable>
      )}
    />
  );
}

// File: mobile/src/screens/NotificationsScreen.tsx
// END OF FILE