// Project: Via Nostra
// File: mobile/src/ui.tsx
// Purpose: The small building blocks every screen uses: buttons, text boxes with a
//          label, cards, badges, messages and a loading spinner.

import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { colors, radius } from './theme';

type ButtonKind = 'primary' | 'ghost' | 'danger' | 'ok';

export function Button({
  title,
  onPress,
  kind = 'primary',
  disabled,
  loading,
}: {
  title: string;
  onPress: () => void;
  kind?: ButtonKind;
  disabled?: boolean;
  loading?: boolean;
}) {
  const background = { primary: colors.primary, ghost: colors.surface, danger: colors.danger, ok: colors.ok }[kind];
  const off = Boolean(disabled || loading);
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: background,
          borderWidth: kind === 'ghost' ? 1 : 0,
          opacity: off ? 0.5 : pressed ? 0.85 : 1,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={kind === 'ghost' ? colors.text : '#ffffff'} />
      ) : (
        <Text style={[styles.buttonText, { color: kind === 'ghost' ? colors.text : '#ffffff' }]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function Input({
  label,
  error,
  style,
  ...props
}: TextInputProps & { label: string; error?: string }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.muted}
        style={[styles.input, error ? { borderColor: colors.danger } : null, style]}
        {...props}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Badge({ text, tone = 'neutral' }: { text: string; tone?: 'neutral' | 'ok' | 'warn' | 'bad' }) {
  const color = { neutral: colors.muted, ok: colors.ok, warn: colors.warn, bad: colors.danger }[tone];
  return (
    <View style={[styles.badge, { borderColor: color }]}>
      <Text style={{ color, fontSize: 12, fontWeight: '700' }}>{text}</Text>
    </View>
  );
}

export function Message({ text, tone = 'info' }: { text: string; tone?: 'info' | 'ok' | 'error' }) {
  if (!text) {
    return null;
  }
  const color = { info: colors.warn, ok: colors.ok, error: colors.danger }[tone];
  return (
    <View style={[styles.message, { borderColor: color }]}>
      <Text style={{ color, fontSize: 14 }}>{text}</Text>
    </View>
  );
}

export function Spinner() {
  return (
    <View style={{ padding: 32, alignItems: 'center' }}>
      <ActivityIndicator size="large" color={colors.primary} />
    </View>
  );
}

export function Heading({ children }: { children: ReactNode }) {
  return <Text style={styles.heading}>{children}</Text>;
}

export function Muted({ children }: { children: ReactNode }) {
  return <Text style={{ color: colors.muted, fontSize: 13 }}>{children}</Text>;
}

const styles = StyleSheet.create({
  button: {
    minHeight: 46,
    borderRadius: radius,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  buttonText: { fontSize: 16, fontWeight: '700' },
  label: { color: colors.muted, fontSize: 13, fontWeight: '600', marginBottom: 4 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.surface,
  },
  error: { color: colors.danger, fontSize: 12, marginTop: 4 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 12,
  },
  badge: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 2,
  },
  message: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
    backgroundColor: colors.surface,
  },
  heading: { fontSize: 22, fontWeight: '800', color: colors.text, marginBottom: 12 },
});

// File: mobile/src/ui.tsx
// END OF FILE