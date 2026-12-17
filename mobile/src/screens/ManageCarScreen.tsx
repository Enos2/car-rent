// Project: Via Nostra
// File: mobile/src/screens/ManageCarScreen.tsx
// Purpose: Managing one car: its status and what is still missing, its long-rental discounts
//          (a percentage off for 7 days or more and a larger one for 28 days or more), the
//          three documents (logbook, registration, insurance with its expiry date), the
//          photos (add and delete), choosing the hub and sending the car for review, and,
//          once the car can be booked, its insurance (how many days are left, and uploading
//          a renewed policy for a hub manager to check) and blocking and unblocking dates,
//          and pausing, resuming or removing it. What can be changed at each stage is
//          decided by the API; this screen only shows the buttons that fit.

import { useCallback, useEffect, useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { authHeaders, describeError, request, uploadFile, type ApiResult, type UploadFile } from '../api';
import { API_URL } from '../config';
import { carStatusLabel } from '../carStatus';
import { Chip } from '../chips';
import { DATE_PATTERN, formatDate, formatMoney } from '../format';
import { useNav } from '../nav';
import { pickDocument, pickPhoto } from '../pick';
import { rentalPrice } from '../pricing';
import { colors } from '../theme';
import type { CarDocument, Hub, OwnerCarDetail } from '../types';
import { Badge, Button, Card, Heading, Input, Message, Muted, Spinner } from '../ui';

const DOCS: Array<{ type: CarDocument['docType']; label: string }> = [
  { type: 'logbook', label: 'Logbook' },
  { type: 'registration', label: 'Registration' },
  { type: 'insurance', label: 'Insurance' },
];

const DOCUMENT_STATUSES = ['draft', 'rejected'];
const PHOTO_STATUSES = ['draft', 'rejected', 'paused'];
const REMOVABLE_STATUSES = ['draft', 'rejected', 'paused', 'awaiting_dropoff'];
const BLOCK_STATUSES = ['live', 'paused'];

type Block = { id: string; startDate: string; endDate: string; note: string | null };

type InsuranceInfo = {
  car: { status: string; pausedForInsurance: boolean };
  insurance: { expiresOn: string; daysLeft: number; expired: boolean } | null;
  pending: { id: string; expiresOn: string } | null;
  lastRejected: { reason: string | null } | null;
};

export default function ManageCarScreen({ id }: { id: string }) {
  const nav = useNav();
  const [data, setData] = useState<OwnerCarDetail | null>(null);
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [insuranceInfo, setInsuranceInfo] = useState<InsuranceInfo | null>(null);
  const [hubId, setHubId] = useState('');
  const [expiry, setExpiry] = useState('');
  const [renewalExpiry, setRenewalExpiry] = useState('');
  const [blockStart, setBlockStart] = useState('');
  const [blockEnd, setBlockEnd] = useState('');
  const [blockNote, setBlockNote] = useState('');
  const [weekly, setWeekly] = useState('0');
  const [monthly, setMonthly] = useState('0');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [tone, setTone] = useState<'ok' | 'error' | 'info'>('info');
  const [confirmRemove, setConfirmRemove] = useState(false);

  const load = useCallback(async () => {
    const [car, hubList, blockList, insurance, longStay] = await Promise.all([
      request<OwnerCarDetail>(`/cars/mine/${encodeURIComponent(id)}`),
      request<{ items: Hub[] }>('/hubs', { auth: false }),
      request<{ items: Block[] }>(`/cars/${encodeURIComponent(id)}/blocks`),
      request<InsuranceInfo>(`/cars/${encodeURIComponent(id)}/insurance`),
      request<{ weeklyPercent: number; monthlyPercent: number }>(`/cars/${encodeURIComponent(id)}/long-stay`, { auth: false }),
    ]);
    if (!car.ok) {
      setError(describeError(car.error));
      return;
    }
    setError('');
    setData(car.data);
    if (hubList.ok) {
      setHubs(hubList.data.items);
      setHubId((current) => current || hubList.data.items[0]?.id || '');
    }
    if (blockList.ok) {
      setBlocks(blockList.data.items);
    }
    if (insurance.ok) {
      setInsuranceInfo(insurance.data);
    }
    if (longStay.ok) {
      setWeekly(String(longStay.data.weeklyPercent));
      setMonthly(String(longStay.data.monthlyPercent));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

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

  async function addPhoto() {
    const file: UploadFile | null = await pickPhoto();
    if (file) {
      await run(() => uploadFile(`/cars/${encodeURIComponent(id)}/photos`, file), 'Photo added.');
    }
  }

  async function addDocument(type: CarDocument['docType']) {
    if (type === 'insurance' && !DATE_PATTERN.test(expiry.trim())) {
      setTone('error');
      setMessage('Type the insurance expiry date first, like 2027-06-30.');
      return;
    }
    const file = await pickDocument();
    if (!file) {
      return;
    }
    const query = type === 'insurance' ? `?expiresOn=${expiry.trim()}` : '';
    await run(
      () => uploadFile(`/cars/${encodeURIComponent(id)}/documents/${type}${query}`, file),
      `${DOCS.find((doc) => doc.type === type)?.label ?? 'Document'} uploaded.`,
    );
  }

  async function renewInsurance() {
    if (!DATE_PATTERN.test(renewalExpiry.trim())) {
      setTone('error');
      setMessage('Type the date the new policy ends, like 2027-06-30.');
      return;
    }
    const file = await pickDocument();
    if (!file) {
      return;
    }
    const ok = await run(
      () => uploadFile(`/cars/${encodeURIComponent(id)}/insurance?expiresOn=${renewalExpiry.trim()}`, file),
      'Sent. A hub manager will check it, and you will be told the result.',
    );
    if (ok) {
      setRenewalExpiry('');
    }
  }

  async function addBlock() {
    if (!DATE_PATTERN.test(blockStart.trim()) || !DATE_PATTERN.test(blockEnd.trim())) {
      setTone('error');
      setMessage('Write both dates like 2026-12-24.');
      return;
    }
    const ok = await run(
      () =>
        request(`/cars/${encodeURIComponent(id)}/blocks`, {
          method: 'POST',
          body: {
            startDate: blockStart.trim(),
            endDate: blockEnd.trim(),
            ...(blockNote.trim() ? { note: blockNote.trim() } : {}),
          },
        }),
      'Those dates are blocked. Nobody can book the car on them.',
    );
    if (ok) {
      setBlockStart('');
      setBlockEnd('');
      setBlockNote('');
    }
  }

  async function saveLongStay() {
    if (!/^\d{1,2}$/.test(weekly.trim()) || !/^\d{1,2}$/.test(monthly.trim())) {
      setTone('error');
      setMessage('Write each discount as a whole number from 0 to 50.');
      return;
    }
    await run(
      () =>
        request(`/cars/${encodeURIComponent(id)}/long-stay`, {
          method: 'PUT',
          body: { weeklyPercent: Number(weekly), monthlyPercent: Number(monthly) },
        }),
      'Saved. The new discounts apply to bookings made from now on.',
    );
  }

  if (error && !data) {
    return <View style={{ padding: 16 }}><Message text={error} tone="error" /></View>;
  }
  if (!data) {
    return <Spinner />;
  }

  const { car, documents, photos, readiness } = data;
  const label = carStatusLabel(car.status);
  const listingPhotos = photos.filter((photo) => photo.kind === 'listing');
  const base = `/cars/${encodeURIComponent(car.id)}`;
  const canEditDocuments = DOCUMENT_STATUSES.includes(car.status);
  const canEditPhotos = PHOTO_STATUSES.includes(car.status);
  const policy = insuranceInfo?.insurance ?? null;
  const exampleWeek = rentalPrice(car.dailyPriceMinor, 7, {
    weeklyPercent: /^\d{1,2}$/.test(weekly) ? Number(weekly) : 0,
    monthlyPercent: /^\d{1,2}$/.test(monthly) ? Number(monthly) : 0,
  });

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Heading>
        {car.year} {car.make} {car.model}
      </Heading>
      <Badge text={label.text} tone={label.tone} />
      <Muted>
        {car.plateNumber} · {formatMoney(car.dailyPriceMinor, car.currency)} / day
      </Muted>
      <View style={{ height: 12 }} />
      <Message text={message} tone={tone} />

      {car.status === 'rejected' ? (
        <Message text="Our team sent this car back. Open the car on the website to read why, fix it here, then send it again." tone="info" />
      ) : null}
      {car.status === 'submitted' ? <Message text="Our team is reviewing your documents. We will tell you when they are done." tone="info" /> : null}
      {car.status === 'awaiting_dropoff' ? (
        <Message text="Approved. Bring the car to the hub you chose. It goes live after the hub inspection." tone="ok" />
      ) : null}
      {car.status === 'suspended' ? <Message text="This car was suspended by our team. Contact support." tone="error" /> : null}

      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginVertical: 8 }}>Long-rental discounts</Text>
      <Card>
        <Muted>Offer renters a lower price for longer rentals. The discount comes off your price. Bookings that already exist keep their price.</Muted>
        <View style={{ height: 8 }} />
        <Input label="Off for 7 days or more (%)" value={weekly} onChangeText={setWeekly} keyboardType="number-pad" maxLength={2} />
        <Input label="Off for 28 days or more (%)" value={monthly} onChangeText={setMonthly} keyboardType="number-pad" maxLength={2} />
        <Muted>
          7 days would cost {formatMoney(exampleWeek.subtotalMinor, car.currency)}
          {exampleWeek.discountMinor > 0 ? ` instead of ${formatMoney(exampleWeek.grossMinor, car.currency)}` : ''}. The most you can offer is 50%, and the discount for 28 days cannot be smaller.
        </Muted>
        <View style={{ height: 8 }} />
        <Button title="Save the discounts" loading={busy} onPress={() => void saveLongStay()} />
      </Card>

      {BLOCK_STATUSES.includes(car.status) && insuranceInfo ? (
        <>
          <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginVertical: 8 }}>Insurance</Text>
          {insuranceInfo.car.pausedForInsurance ? (
            <Message text="This car is paused because its insurance ended. It cannot be booked until a renewed policy is approved." tone="error" />
          ) : null}
          <Card>
            {policy ? (
              <>
                <Text style={{ color: colors.text, fontWeight: '700' }}>Valid until {formatDate(policy.expiresOn)}</Text>
                <View style={{ flexDirection: 'row', marginTop: 6 }}>
                  <Badge
                    text={policy.expired ? 'Ended' : `${policy.daysLeft} ${policy.daysLeft === 1 ? 'day' : 'days'} left`}
                    tone={policy.expired ? 'bad' : policy.daysLeft <= 30 ? 'warn' : 'ok'}
                  />
                </View>
              </>
            ) : (
              <Muted>No insurance is on file for this car.</Muted>
            )}
            <Muted>You are warned 30, 14, 7, 3 and 1 days before it ends. On the day it ends the car is paused automatically.</Muted>
          </Card>
          {insuranceInfo.pending ? (
            <Message text={`A renewal ending ${formatDate(insuranceInfo.pending.expiresOn)} is waiting to be checked. You will be told the result.`} tone="info" />
          ) : (
            <Card>
              {insuranceInfo.lastRejected ? (
                <Message text={`Your last renewal was not accepted: ${insuranceInfo.lastRejected.reason ?? ''}. Please upload it again.`} tone="error" />
              ) : null}
              <Input label="The new policy ends on" value={renewalExpiry} onChangeText={setRenewalExpiry} placeholder="2027-06-30" autoCorrect={false} />
              <Button title="Upload the renewed policy" loading={busy} disabled={!renewalExpiry.trim()} onPress={() => void renewInsurance()} />
              <Muted>A hub manager checks it, usually within one working day. Do not wait for the last day.</Muted>
            </Card>
          )}
        </>
      ) : null}

      {BLOCK_STATUSES.includes(car.status) ? (
        <>
          <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginVertical: 8 }}>Blocked dates</Text>
          <Muted>Block days you need the car yourself, or when it is being serviced. Nobody can book it on those days.</Muted>
          <View style={{ height: 8 }} />
          {blocks.length === 0 ? (
            <Muted>You have not blocked any dates.</Muted>
          ) : (
            blocks.map((block) => (
              <Card key={block.id}>
                <Text style={{ fontWeight: '700', color: colors.text }}>
                  {formatDate(block.startDate)} to {formatDate(block.endDate)}
                </Text>
                {block.note ? <Muted>{block.note}</Muted> : null}
                <View style={{ marginTop: 8 }}>
                  <Button
                    title="Remove this block"
                    kind="ghost"
                    disabled={busy}
                    onPress={() => void run(() => request(`${base}/blocks/${encodeURIComponent(block.id)}`, { method: 'DELETE' }), 'The block was removed.')}
                  />
                </View>
              </Card>
            ))
          )}
          <Card>
            <Input label="Unavailable from" value={blockStart} onChangeText={setBlockStart} placeholder="2026-12-24" autoCorrect={false} />
            <Input label="Available again from" value={blockEnd} onChangeText={setBlockEnd} placeholder="2026-12-27" autoCorrect={false} />
            <Input label="Note for yourself (optional)" value={blockNote} onChangeText={setBlockNote} maxLength={200} />
            <Button title="Block these dates" loading={busy} disabled={!blockStart.trim() || !blockEnd.trim()} onPress={() => void addBlock()} />
          </Card>
        </>
      ) : null}

      {canEditDocuments ? (
        <Card>
          <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 6 }}>Before you can send it</Text>
          {readiness.ready ? (
            <Muted>Everything is ready. Choose a hub below and send the car for review.</Muted>
          ) : (
            readiness.problems.map((problem) => <Muted key={problem}>• {problem}</Muted>)
          )}
        </Card>
      ) : null}

      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginVertical: 8 }}>Documents</Text>
      {canEditDocuments ? (
        <Input
          label="Insurance expiry date (needed to upload insurance)"
          value={expiry}
          onChangeText={setExpiry}
          placeholder="2027-06-30"
          autoCorrect={false}
        />
      ) : null}
      {DOCS.map((doc) => {
        const uploaded = documents.find((entry) => entry.docType === doc.type);
        return (
          <Card key={doc.type}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{doc.label}</Text>
              <Badge text={uploaded ? 'Uploaded' : 'Missing'} tone={uploaded ? 'ok' : 'warn'} />
            </View>
            {uploaded?.expiresOn ? <Muted>Valid until {uploaded.expiresOn}</Muted> : null}
            {canEditDocuments ? (
              <View style={{ marginTop: 10 }}>
                <Button
                  title={uploaded ? `Replace the ${doc.label.toLowerCase()}` : `Upload the ${doc.label.toLowerCase()}`}
                  kind="ghost"
                  disabled={busy}
                  onPress={() => void addDocument(doc.type)}
                />
              </View>
            ) : null}
          </Card>
        );
      })}

      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginVertical: 8 }}>
        Photos ({listingPhotos.length} of 10, at least 3)
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 }}>
        {listingPhotos.map((photo) => (
          <View key={photo.id} style={{ marginRight: 10, marginBottom: 10, width: 140 }}>
            <Image
              source={{ uri: `${API_URL}/cars/${car.id}/photos/${photo.id}`, headers: authHeaders() }}
              style={{ width: 140, height: 100, borderRadius: 10, backgroundColor: colors.border }}
              resizeMode="cover"
            />
            {canEditPhotos ? (
              <Button
                title="Delete"
                kind="ghost"
                disabled={busy}
                onPress={() => void run(() => request(`${base}/photos/${encodeURIComponent(photo.id)}`, { method: 'DELETE' }), 'Photo deleted.')}
              />
            ) : null}
          </View>
        ))}
      </View>
      {canEditPhotos ? (
        <Button title="Add a photo" disabled={busy || listingPhotos.length >= 10} onPress={() => void addPhoto()} />
      ) : (
        <Muted>Photos can only change while a car is a draft, sent back or paused.</Muted>
      )}

      {canEditDocuments ? (
        <Card>
          <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 8 }}>Where will you drop the car off?</Text>
          {hubs.length === 0 ? (
            <Muted>No hub is open yet.</Muted>
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {hubs.map((hub) => (
                <Chip key={hub.id} text={`${hub.name}, ${hub.city}`} selected={hub.id === hubId} onPress={() => setHubId(hub.id)} />
              ))}
            </View>
          )}
          <View style={{ height: 8 }} />
          <Button
            title="Send for review"
            loading={busy}
            disabled={!readiness.ready || !hubId}
            onPress={() => void run(() => request(`${base}/submit`, { method: 'POST', body: { hubId } }), 'Sent for review. We will tell you when it is checked.')}
          />
        </Card>
      ) : null}

      {car.status === 'live' ? (
        <Button title="Pause this car" kind="ghost" loading={busy} onPress={() => void run(() => request(`${base}/pause`, { method: 'POST' }), 'The car is paused and no longer shown to renters.')} />
      ) : null}
      {car.status === 'paused' ? (
        <Button title="Make it live again" loading={busy} onPress={() => void run(() => request(`${base}/resume`, { method: 'POST' }), 'The car is live again.')} />
      ) : null}
      {car.status === 'live' ? <Muted>To remove a live car, pause it first.</Muted> : null}

      {REMOVABLE_STATUSES.includes(car.status) ? (
        confirmRemove ? (
          <Card>
            <Text style={{ color: colors.text, marginBottom: 8 }}>Remove this car from Via Nostra? This cannot be undone.</Text>
            <Button
              title="Yes, remove it"
              kind="danger"
              loading={busy}
              onPress={() =>
                void run(() => request(`${base}/retire`, { method: 'POST' }), 'The car was removed.').then((ok) => {
                  if (ok) {
                    nav.back();
                  }
                })
              }
            />
            <Button title="Keep it" kind="ghost" onPress={() => setConfirmRemove(false)} />
          </Card>
        ) : (
          <Button title="Remove this car" kind="ghost" onPress={() => setConfirmRemove(true)} />
        )
      ) : null}
    </ScrollView>
  );
}

// File: mobile/src/screens/ManageCarScreen.tsx
// END OF FILE