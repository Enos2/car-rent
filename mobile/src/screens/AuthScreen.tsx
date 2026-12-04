// Project: Via Nostra
// File: mobile/src/screens/AuthScreen.tsx
// Purpose: The first screen for someone who is not logged in: log in, then (for people who
//          use two-factor login) the 6-digit code, or sign up. Signing up needs the
//          terms and conditions to be accepted.

import { useState } from 'react';
import { KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { WEB_URL } from '../config';
import { useSession, type LoginResult } from '../session';
import { colors } from '../theme';
import { Button, Card, Heading, Input, Message, Muted } from '../ui';

type Mode = 'login' | 'register' | 'mfa';

export default function AuthScreen() {
  const session = useSession();
  const [mode, setMode] = useState<Mode>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [mfaToken, setMfaToken] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function run(work: () => Promise<LoginResult>) {
    setBusy(true);
    setMessage('');
    const result = await work();
    setBusy(false);
    if (result.kind === 'mfa') {
      setMfaToken(result.mfaToken);
      setCode('');
      setMode('mfa');
    } else if (result.kind === 'error') {
      setMessage(result.message);
      // A finished or expired code step starts again from the password.
      if (mode === 'mfa' && result.message.toLowerCase().includes('expired')) {
        setMode('login');
      }
    }
  }

  function submitRegister() {
    if (password !== confirm) {
      setMessage('The passwords do not match.');
      return;
    }
    if (!accepted) {
      setMessage('Please accept the terms and conditions.');
      return;
    }
    void run(() => session.register({ fullName, email, password }));
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 60 }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 30, fontWeight: '800', color: colors.primary, marginBottom: 4 }}>Via Nostra</Text>
        <Muted>Rent the car you need. Share the car you own.</Muted>
        <View style={{ height: 20 }} />

        <Card>
          {mode === 'mfa' ? (
            <>
              <Heading>Enter your code</Heading>
              <Muted>Type the 6-digit code from your authenticator app, or a recovery code.</Muted>
              <View style={{ height: 12 }} />
              <Message text={message} tone="error" />
              <Input label="Code" value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} maxLength={14} />
              <Button title="Log in" loading={busy} onPress={() => void run(() => session.verifyMfa(mfaToken, code))} />
              <Button title="Start again" kind="ghost" onPress={() => { setMode('login'); setMessage(''); }} />
            </>
          ) : mode === 'login' ? (
            <>
              <Heading>Log in</Heading>
              <Message text={message} tone="error" />
              <Input label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoCorrect={false} />
              <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry />
              <Button title="Log in" loading={busy} onPress={() => void run(() => session.login(email, password))} />
              <Button title="Create an account" kind="ghost" onPress={() => { setMode('register'); setMessage(''); }} />
            </>
          ) : (
            <>
              <Heading>Create an account</Heading>
              <Message text={message} tone="error" />
              <Input label="Full name" value={fullName} onChangeText={setFullName} />
              <Input label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoCorrect={false} />
              <Input label="Password (8+ characters, a letter and a number)" value={password} onChangeText={setPassword} secureTextEntry />
              <Input label="Confirm password" value={confirm} onChangeText={setConfirm} secureTextEntry />
              <Pressable onPress={() => setAccepted((value) => !value)} style={{ flexDirection: 'row', marginBottom: 6 }}>
                <Text style={{ fontSize: 18, marginRight: 8 }}>{accepted ? '☑' : '☐'}</Text>
                <Text style={{ flex: 1, color: colors.text }}>I accept the terms and conditions</Text>
              </Pressable>
              <Pressable onPress={() => void Linking.openURL(`${WEB_URL}/legal/terms`)}>
                <Text style={{ color: colors.primary, marginBottom: 12 }}>Read the terms</Text>
              </Pressable>
              <Button title="Sign up" loading={busy} onPress={submitRegister} />
              <Button title="I already have an account" kind="ghost" onPress={() => { setMode('login'); setMessage(''); }} />
            </>
          )}
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// File: mobile/src/screens/AuthScreen.tsx
// END OF FILE