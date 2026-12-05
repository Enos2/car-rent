// Project: Via Nostra
// File: mobile/src/chips.tsx
// Purpose: A small tappable choice, used where a person picks one option from a short
//          list (gearbox, fuel, hub). The chosen one is filled in.

import { Pressable, Text } from 'react-native';
import { colors } from './theme';

export function Chip({ text, selected, onPress }: { text: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={{
        borderWidth: 1,
        borderColor: selected ? colors.primary : colors.border,
        backgroundColor: selected ? colors.primary : colors.surface,
        borderRadius: 999,
        paddingHorizontal: 14,
        paddingVertical: 8,
        marginRight: 8,
        marginBottom: 8,
      }}
    >
      <Text style={{ color: selected ? '#ffffff' : colors.text, fontWeight: '600' }}>{text}</Text>
    </Pressable>
  );
}

// File: mobile/src/chips.tsx
// END OF FILE