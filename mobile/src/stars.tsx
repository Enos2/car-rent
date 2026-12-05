// Project: Via Nostra
// File: mobile/src/stars.tsx
// Purpose: Shows a rating from 1 to 5 as filled and empty stars.

import { Text } from 'react-native';

export function Stars({ value }: { value: number }) {
  const full = Math.max(0, Math.min(5, Math.round(value)));
  return (
    <Text style={{ color: '#e0a800', fontSize: 16 }}>
      {'★'.repeat(full)}
      {'☆'.repeat(5 - full)}
    </Text>
  );
}

// File: mobile/src/stars.tsx
// END OF FILE