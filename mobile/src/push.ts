// Project: Via Nostra
// File: mobile/src/push.ts
// Purpose: Turns push notifications on and off for this phone: asks for permission, gets
//          the phone's push address from Expo, and tells the Via Nostra API about it. Also
//          turns the link inside a notification into the screen it should open (including a
//          car with the dates an availability alert is about). Push does not work in a
//          browser, so there it explains that instead of failing.

import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { describeError, request } from './api';
import type { Route } from './nav';
import * as store from './storage';

const PUSH_KEY = 'vn_push_token';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

export type PushResult = { ok: true } | { ok: false; message: string };

export async function isPushOn(): Promise<boolean> {
  return (await store.getItem(PUSH_KEY)) !== null;
}

export async function enablePush(): Promise<PushResult> {
  if (Platform.OS === 'web') {
    return { ok: false, message: 'Notifications work on a phone, not in the browser.' };
  }
  if (!Device.isDevice) {
    return { ok: false, message: 'Notifications need a real phone, not an emulator.' };
  }
  const platform = Platform.OS === 'ios' ? 'ios' : 'android';

  try {
    if (platform === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Via Nostra',
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }

    let status = (await Notifications.getPermissionsAsync()).status;
    if (status !== 'granted') {
      status = (await Notifications.requestPermissionsAsync()).status;
    }
    if (status !== 'granted') {
      return { ok: false, message: 'Notifications are switched off for this app in your phone settings.' };
    }

    const projectId =
      (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ??
      Constants.easConfig?.projectId;
    const pushToken = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);

    const result = await request<unknown>('/account/push-token', {
      method: 'POST',
      body: { token: pushToken.data, platform },
    });
    if (!result.ok) {
      return { ok: false, message: describeError(result.error) };
    }
    await store.setItem(PUSH_KEY, pushToken.data);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      message: `Could not turn notifications on: ${error instanceof Error ? error.message : 'unknown error'}`,
    };
  }
}

// Best effort: a failure here must never stop a logout.
export async function disablePush(): Promise<void> {
  const token = await store.getItem(PUSH_KEY);
  if (!token) {
    return;
  }
  await request<unknown>('/account/push-token/remove', { method: 'POST', body: { token } });
  await store.deleteItem(PUSH_KEY);
}

// Turns the link in a notification (the same links the website uses) into an app screen.
export function linkToRoute(link: string): Route | null {
  const chat = /^\/bookings\/([0-9a-f-]{36})\/messages$/i.exec(link);
  if (chat?.[1]) {
    return { name: 'chat', bookingId: chat[1] };
  }
  const photos = /^\/bookings\/([0-9a-f-]{36})\/photos$/i.exec(link);
  if (photos?.[1]) {
    return { name: 'bookingPhotos', bookingId: photos[1] };
  }
  const booking = /^\/bookings\/([0-9a-f-]{36})$/i.exec(link);
  if (booking?.[1]) {
    return { name: 'booking', id: booking[1] };
  }
  // A car, with the dates of an availability alert when the link has them.
  const car = /^\/cars\/([0-9a-f-]{36})(?:\?start=(\d{4}-\d{2}-\d{2})&end=(\d{4}-\d{2}-\d{2}))?$/i.exec(link);
  if (car?.[1]) {
    return {
      name: 'car',
      id: car[1],
      ...(car[2] ? { start: car[2] } : {}),
      ...(car[3] ? { end: car[3] } : {}),
    };
  }
  // One of the owner's cars, or one of its pages (its calendar or its insurance): the management screen.
  const owned = /^\/owner\/cars\/([0-9a-f-]{36})(\/[a-z-]+)?$/i.exec(link);
  if (owned?.[1]) {
    return { name: 'manageCar', id: owned[1] };
  }
  const dispute = /^\/disputes\/([0-9a-f-]{36})$/i.exec(link);
  if (dispute?.[1]) {
    return { name: 'dispute', id: dispute[1] };
  }
  if (link === '/disputes') {
    return { name: 'disputes' };
  }
  // Our answer to a support message: Help and contact opens from the account screen.
  if (link === '/account/support') {
    return { name: 'account' };
  }
  if (link === '/alerts') {
    return { name: 'alerts' };
  }
  if (link === '/verify') {
    return { name: 'verify' };
  }
  if (link === '/owner/bookings' || link === '/owner/payouts' || link.startsWith('/owner/cars')) {
    return { name: 'owner' };
  }
  if (link === '/owner/promotions') {
    return { name: 'promotions' };
  }
  return null;
}

// File: mobile/src/push.ts
// END OF FILE