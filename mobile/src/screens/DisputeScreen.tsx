// Project: Via Nostra
// File: mobile/src/screens/DisputeScreen.tsx
// Purpose: One dispute: what it is about, the conversation with the other person and
//          Via Nostra support, photo evidence (add and view), the support team's decision
//          once there is one, and a way for the person who opened it to withdraw it.
//          While it is open the screen refreshes every 15 seconds.

import { useCallback, useEffect, useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { authHeaders, describeError, request, uploadFile, type ApiResult } from '../api';
import { API_URL } from '../config';
import { categoryLabel, disputeStatus, outcomeText } from '../disputeLabels';
import { formatDate, formatDateTime } from '../format';
import { pickPhoto } from '../pick';
import { colors } from '../theme';
import { Badge, Button, Card, Heading, Input, Message, Muted, Spinner } from '../ui';

type Detail = {
  dispute: {
    id: string;
    category: string;
    description: string;
    status: string;
    outcome: string | null;
    resolution: string | null;
    createdAt: string;
    openedByRole: 'renter' | 'owner';
    openedByMe: boolean;
  };
  viewerRole: string;
  booking: { carMake: string; carModel: string; startDate: string; endDate: string };
  parties: { otherPartyName?: string };
  messages: Array<{ id: string; authorRole: string; body: string; createdAt: string; mine: boolean }>;
  attachments: Array<{ id: string; uploaderRole: string; createdAt: string }>;
};

function roleName(role: string, mine: boolean): string {
  if (mine) {
    return 'You';
  }
  return role === 'staff' ? 'Via Nostra support' : role === 'owner' ? 'Owner' : 'Renter';
}

export default function DisputeScreen({ id }: { id: string }) {
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [tone, setTone] = useState<'ok' | 'error' | 'info'>('info');
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);

  const load = useCallback(async () => {
    const result = await request<Detail>(`/disputes/${encodeURIComponent(id)}`);
    if (!result.ok) {
      setError(describeError(result.error));
      return;
    }
    setError('');
    setData(result.data);
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const isOpen = data?.dispute.status === 'open';
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    const timer = setInterval(() => void load(), 15_000);
    return () => clearInterval(timer);
  }, [isOpen, load]);

  async function run(work: () => Promise<ApiResult<unknown>>, success: string): Promise<boolean> {
    setBusy(true);
    setMessage('');
    const result = await work();
    setBusy(false);
    setTone(result.ok ? 'ok' : 'error');
    setMessage(result.ok ? success : describeError(result.error));
    if (result.ok) {
      await load();
    }
    return result.ok;
  }

  async function sendReply() {
    const ok = await run(
      () => request(`/disputes/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { body: reply.trim() } }),
      'Message sent.',
    );
    if (ok) {
      setReply('');
    }
  }

  async function addPhoto() {
    const file = await pickPhoto();
    if (file) {
      await run(() => uploadFile(`/disputes/${encodeURIComponent(id)}/attachments`, file), 'Photo added.');
    }
  }

  if (error && !data) {
    return <View style={{ padding: 16 }}><Message text={error} tone="error" /></View>;
  }
  if (!data) {
    return <Spinner />;
  }

  const { dispute, booking } = data;
  const status = disputeStatus(dispute.status);
  const outcome = outcomeText(dispute.outcome, dispute.openedByMe);

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Heading>
        {categoryLabel(dispute.category)}: {booking.carMake} {booking.carModel}
      </Heading>
      <Badge text={status.text} tone={status.tone} />
      <Muted>
        Rental {formatDate(booking.startDate)} to {formatDate(booking.endDate)}
        {data.parties.otherPartyName ? ` · with ${data.parties.otherPartyName}` : ''}
      </Muted>
      <View style={{ height: 12 }} />
      <Message text={message} tone={tone} />

      <Card>
        <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 4 }}>
          {dispute.openedByMe ? 'You opened this dispute' : 'The other person opened this dispute'}
        </Text>
        <Text style={{ color: colors.text }}>{dispute.description}</Text>
        <Muted>{formatDateTime(dispute.createdAt)}</Muted>
      </Card>

      {dispute.status === 'resolved' ? (
        <Card style={{ borderColor: colors.ok }}>
          <Text style={{ fontWeight: '700', color: colors.ok }}>{outcome}</Text>
          {dispute.resolution ? <Text style={{ color: colors.text, marginTop: 4 }}>{dispute.resolution}</Text> : null}
          <Muted>The decision records who was right. It does not move money by itself.</Muted>
        </Card>
      ) : null}
      {dispute.status === 'withdrawn' ? <Message text="This dispute was withdrawn." tone="info" /> : null}

      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginVertical: 8 }}>Conversation</Text>
      {data.messages.length === 0 ? (
        <Muted>No messages yet.</Muted>
      ) : (
        data.messages.map((entry) => (
          <View
            key={entry.id}
            style={{
              alignSelf: entry.mine ? 'flex-end' : 'flex-start',
              maxWidth: '88%',
              backgroundColor: entry.mine ? '#e8f0ff' : colors.surface,
              borderColor: colors.border,
              borderWidth: 1,
              borderRadius: 12,
              padding: 10,
              marginBottom: 8,
            }}
          >
            <Text style={{ fontWeight: '700', color: colors.text, fontSize: 12 }}>{roleName(entry.authorRole, entry.mine)}</Text>
            <Text style={{ color: colors.text }}>{entry.body}</Text>
            <Muted>{formatDateTime(entry.createdAt)}</Muted>
          </View>
        ))
      )}

      {isOpen ? (
        <Card>
          <Input label="Reply" value={reply} onChangeText={setReply} multiline maxLength={2000} style={{ minHeight: 70 }} />
          <Button title="Send" loading={busy} disabled={reply.trim().length === 0} onPress={() => void sendReply()} />
        </Card>
      ) : null}

      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginVertical: 8 }}>
        Photo evidence ({data.attachments.length} of 10)
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {data.attachments.map((attachment) => (
          <View key={attachment.id} style={{ marginRight: 10, marginBottom: 10 }}>
            <Image
              source={{ uri: `${API_URL}/disputes/${dispute.id}/attachments/${attachment.id}`, headers: authHeaders() }}
              style={{ width: 130, height: 100, borderRadius: 10, backgroundColor: colors.border }}
              resizeMode="cover"
            />
            <Muted>{roleName(attachment.uploaderRole, false)}</Muted>
          </View>
        ))}
      </View>
      {isOpen ? <Button title="Add a photo" kind="ghost" disabled={busy || data.attachments.length >= 10} onPress={() => void addPhoto()} /> : null}

      {isOpen && dispute.openedByMe ? (
        confirmWithdraw ? (
          <Card>
            <Text style={{ color: colors.text, marginBottom: 8 }}>Withdraw this dispute? The other person is told and it closes.</Text>
            <Button
              title="Yes, withdraw it"
              kind="danger"
              loading={busy}
              onPress={() => void run(() => request(`/disputes/${encodeURIComponent(id)}/withdraw`, { method: 'POST' }), 'The dispute was withdrawn.')}
            />
            <Button title="Keep it open" kind="ghost" onPress={() => setConfirmWithdraw(false)} />
          </Card>
        ) : (
          <Button title="Withdraw this dispute" kind="ghost" onPress={() => setConfirmWithdraw(true)} />
        )
      ) : null}
    </ScrollView>
  );
}

// File: mobile/src/screens/DisputeScreen.tsx
// END OF FILE