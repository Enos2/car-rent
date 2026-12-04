// Project: Via Nostra
// File: mobile/src/storage.ts
// Purpose: Keeps small secrets (the login tokens) on the device. On a phone they go in
//          the secure storage (the system's keychain); in a browser, which has no such
//          thing, they go in the browser's local storage.

import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export async function getItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  return SecureStore.getItemAsync(key);
}

export async function setItem(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Storage may be switched off in the browser; the login then lasts until the page closes.
    }
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

export async function deleteItem(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      localStorage.removeItem(key);
    } catch {
      // Nothing to remove.
    }
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

// File: mobile/src/storage.ts
// END OF FILE