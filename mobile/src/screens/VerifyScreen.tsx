// Project: Via Nostra
// File: mobile/src/screens/VerifyScreen.tsx
// Purpose: Identity verification from the app: shows which documents this person must
//          upload (the API decides, based on whether they rent, own or are a company),
//          uploads each one from the gallery or files, and sends them for review. While
//          the documents are in review they cannot be changed, and a rejection shows the
//          reviewer's reason.

import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { describeError, request, uploadFile, type ApiResult } from '../api';
import { Chip } from '../chips';
import { pickDocument, pickPhoto } from '../pick';
import { useSession } from '../session';
import { colors } from '../theme';
import { Badge, Button, Card, Heading, Message, Muted, Spinner } from '../ui';

type Requirement = { key: string; label: string; anyOf: string[]; satisfied: boolean };

type VerificationMe = {
  verificationStatus: 'unverified' | 'pending' | 'verified' | 'rejected';
  request: { status: string; rejectionReason?: string | null } | null;
  requirements: Requirement[];
  documents: Array<{ docType: string }>;
};

const TYPE_LABELS: Record<string, string> = {
  national_id: 'National ID',
  passport: 'Passport',
  driving_licence: 'Driving licence',
  selfie: 'Selfie with your ID',
  business_registration: 'Business registration',
  tax_certificate: 'Tax certificate',
  proof_of_address: 'Proof of address',
};

export default function VerifyScreen() {
  const { refresh } = useSession();
  const [data, setData] = useState<VerificationMe | null>(null);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [tone, setTone] = useState<'ok' | 'error' | 'info'>('info');

  const load = useCallback(async () => {
    const result = await request<VerificationMe>('/verification/me');
    if (!result.ok) {
      setError(describeError(result.error));
      return;
    }
    setError('');
    setData(result.data);
    void refresh();
  }, [refresh]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(work: () => Promise<ApiResult<unknown>>, success: string) {
    setBusy(true);
    setMessage('');
    const result = await work();
    setBusy(false);
    setTone(result.ok ? 'ok' : 'error');
    setMessage(result.ok ? success : describeError(result.error));
    if (result.ok) {
      await load();
    }
  }

  async function upload(docType: string) {
    const file = docType === 'selfie' ? await pickPhoto() : await pickDocument();
    if (file) {
      await run(() => uploadFile(`/verification/documents/${docType}`, file), `${TYPE_LABELS[docType] ?? 'Document'} uploaded.`);
    }
  }

  if (error && !data) {
    return <View style={{ padding: 16 }}><Message text={error} tone="error" /></View>;
  }
  if (!data) {
    return <Spinner />;
  }

  const status = data.verificationStatus;
  const editable = status === 'unverified' || status === 'rejected';
  const allDone = data.requirements.length > 0 && data.requirements.every((requirement) => requirement.satisfied);
  const uploaded = new Set(data.documents.map((document) => document.docType));

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Heading>Verify your identity</Heading>
      <Message text={message} tone={tone} />

      {status === 'verified' ? (
        <Card>
          <Badge text="Verified" tone="ok" />
          <Text style={{ color: colors.text, marginTop: 8 }}>You are verified. You can rent and list cars.</Text>
        </Card>
      ) : null}

      {status === 'pending' ? (
        <Card>
          <Badge text="In review" tone="warn" />
          <Text style={{ color: colors.text, marginTop: 8 }}>
            Our team is checking your documents. They cannot be changed while they are in review. We will tell you the result.
          </Text>
        </Card>
      ) : null}

      {status === 'rejected' ? (
        <Message
          text={`Your documents were sent back${data.request?.rejectionReason ? `: ${data.request.rejectionReason}` : ''}. Upload the ones that need changing, then send them again.`}
          tone="error"
        />
      ) : null}

      {editable && status === 'unverified' ? (
        <Muted>Upload clear photos or PDFs (up to 5 MB each). We use them only to check who you are.</Muted>
      ) : null}
      <View style={{ height: 8 }} />

      {data.requirements.map((requirement) => {
        const alreadyUploaded = requirement.anyOf.find((type) => uploaded.has(type));
        const selected = choice[requirement.key] ?? alreadyUploaded ?? requirement.anyOf[0] ?? '';
        return (
          <Card key={requirement.key}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>{requirement.label}</Text>
              <Badge text={requirement.satisfied ? 'Done' : 'Missing'} tone={requirement.satisfied ? 'ok' : 'warn'} />
            </View>

            {editable && requirement.anyOf.length > 1 ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 10 }}>
                {requirement.anyOf.map((type) => (
                  <Chip
                    key={type}
                    text={TYPE_LABELS[type] ?? type}
                    selected={type === selected}
                    onPress={() => setChoice((current) => ({ ...current, [requirement.key]: type }))}
                  />
                ))}
              </View>
            ) : null}

            {editable ? (
              <View style={{ marginTop: 10 }}>
                <Button
                  title={requirement.satisfied ? 'Replace it' : `Upload ${TYPE_LABELS[selected]?.toLowerCase() ?? 'it'}`}
                  kind="ghost"
                  disabled={busy || selected === ''}
                  onPress={() => void upload(selected)}
                />
              </View>
            ) : null}
          </Card>
        );
      })}

      {editable ? (
        <>
          <Button
            title="Send for review"
            loading={busy}
            disabled={!allDone}
            onPress={() => void run(() => request('/verification/submit', { method: 'POST' }), 'Sent for review. We will tell you when it is checked.')}
          />
          {!allDone ? <Muted>Upload everything marked Missing to send your documents.</Muted> : null}
          <Muted>You must confirm your email address before you can upload. Use the link we emailed you.</Muted>
        </>
      ) : null}
    </ScrollView>
  );
}

// File: mobile/src/screens/VerifyScreen.tsx
// END OF FILE