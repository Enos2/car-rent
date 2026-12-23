// Project: Via Nostra
// File: mobile/App.tsx
// Purpose: The start of the app: sets up the login and the navigation, shows the login
//          screen to people who are not logged in, and otherwise the main screens with
//          a header (a back button and a bell with the number of unread notifications),
//          a bar that reminds the person of rentals waiting for their rating, and the
//          tabs: Cars, Bookings, Owner (only for owners) and Account. Tapping a push
//          notification opens the screen it is about.

import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { request } from './src/api';
import { NavProvider, useNav, type Tab } from './src/nav';
import { linkToRoute } from './src/push';
import AccountScreen from './src/screens/AccountScreen';
import AlertsScreen from './src/screens/AlertsScreen';
import AuthScreen from './src/screens/AuthScreen';
import BookingPhotosScreen from './src/screens/BookingPhotosScreen';
import BookingScreen from './src/screens/BookingScreen';
import BookingsScreen from './src/screens/BookingsScreen';
import CarScreen from './src/screens/CarScreen';
import CarsScreen from './src/screens/CarsScreen';
import ChatScreen from './src/screens/ChatScreen';
import DisputeScreen from './src/screens/DisputeScreen';
import DisputesScreen from './src/screens/DisputesScreen';
import ExtendScreen from './src/screens/ExtendScreen';
import FavouritesScreen from './src/screens/FavouritesScreen';
import HubsScreen from './src/screens/HubsScreen';
import InsightsScreen from './src/screens/InsightsScreen';
import ManageCarScreen from './src/screens/ManageCarScreen';
import NewCarScreen from './src/screens/NewCarScreen';
import NewDisputeScreen from './src/screens/NewDisputeScreen';
import NotificationsScreen from './src/screens/NotificationsScreen';
import OwnerProfileScreen from './src/screens/OwnerProfileScreen';
import OwnerScreen from './src/screens/OwnerScreen';
import PromotionsScreen from './src/screens/PromotionsScreen';
import ReceiptScreen from './src/screens/ReceiptScreen';
import ReviewsScreen from './src/screens/ReviewsScreen';
import TripsScreen from './src/screens/TripsScreen';
import VerifyScreen from './src/screens/VerifyScreen';
import { SessionProvider, useSession } from './src/session';
import { colors } from './src/theme';
import { Spinner } from './src/ui';

function Shell({ isOwner }: { isOwner: boolean }) {
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const { route, push } = nav;
  const [unread, setUnread] = useState(0);
  const [toRate, setToRate] = useState(0);

  const refreshCounts = useCallback(async () => {
    const [count, pending] = await Promise.all([
      request<{ count: number }>('/notifications/unread-count'),
      request<{ items: unknown[] }>('/reviews/pending'),
    ]);
    if (count.ok) {
      setUnread(count.data.count);
    }
    if (pending.ok) {
      setToRate(pending.data.items.length);
    }
  }, []);

  // Count again whenever another screen opens, and every 30 seconds.
  useEffect(() => {
    void refreshCounts();
  }, [route.name, refreshCounts]);
  useEffect(() => {
    const timer = setInterval(() => void refreshCounts(), 30_000);
    return () => clearInterval(timer);
  }, [refreshCounts]);

  // Tapping a push notification opens the screen it is about.
  useEffect(() => {
    if (Platform.OS === 'web') {
      return undefined;
    }
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const link = response.notification.request.content.data?.link;
      const target = typeof link === 'string' ? linkToRoute(link) : null;
      if (target) {
        push(target);
      }
    });
    return () => subscription.remove();
  }, [push]);

  const tabs: Array<{ tab: Tab; label: string }> = [
    { tab: 'cars', label: 'Cars' },
    { tab: 'bookings', label: 'Bookings' },
    ...(isOwner ? [{ tab: 'owner' as const, label: 'Owner' }] : []),
    { tab: 'account', label: 'Account' },
  ];

  const activeTab: Tab | null =
    route.name === 'car' || route.name === 'ownerProfile' || route.name === 'hubs' || route.name === 'alerts'
      ? 'cars'
      : route.name === 'booking' ||
          route.name === 'chat' ||
          route.name === 'bookingPhotos' ||
          route.name === 'extend' ||
          route.name === 'trips'
        ? 'bookings'
        : route.name === 'receipt'
          ? route.kind === 'payment'
            ? 'bookings'
            : 'owner'
          : route.name === 'promotions' ||
              route.name === 'newCar' ||
              route.name === 'manageCar' ||
              route.name === 'insights'
            ? 'owner'
            : route.name === 'verify' ||
                route.name === 'favourites' ||
                route.name === 'disputes' ||
                route.name === 'newDispute' ||
                route.name === 'dispute'
              ? 'account'
              : route.name === 'notifications' || route.name === 'reviews'
                ? null
                : route.name;
  const title = {
    cars: 'Cars',
    car: 'Car',
    ownerProfile: 'Owner profile',
    hubs: 'Pick-up hubs',
    alerts: 'Availability alerts',
    trips: 'My trips',
    favourites: 'Saved cars',
    bookings: 'My bookings',
    booking: 'Booking',
    extend: 'Extend rental',
    chat: 'Messages',
    bookingPhotos: 'Condition photos',
    receipt: 'Receipt',
    owner: 'Owner',
    insights: 'Insights',
    newCar: 'Add a car',
    manageCar: 'Manage car',
    promotions: 'Promotions',
    notifications: 'Notifications',
    verify: 'Verify identity',
    reviews: 'Ratings',
    disputes: 'My disputes',
    newDispute: 'Open a dispute',
    dispute: 'Dispute',
    account: 'Account',
  }[route.name];

  let screen;
  switch (route.name) {
    case 'cars':
      screen = <CarsScreen />;
      break;
    case 'car':
      screen = <CarScreen key={`${route.id}-${route.start ?? ''}-${route.end ?? ''}`} id={route.id} start={route.start} end={route.end} />;
      break;
    case 'ownerProfile':
      screen = <OwnerProfileScreen key={route.id} id={route.id} />;
      break;
    case 'hubs':
      screen = <HubsScreen />;
      break;
    case 'alerts':
      screen = <AlertsScreen />;
      break;
    case 'trips':
      screen = <TripsScreen />;
      break;
    case 'favourites':
      screen = <FavouritesScreen />;
      break;
    case 'bookings':
      screen = <BookingsScreen />;
      break;
    case 'booking':
      screen = <BookingScreen key={route.id} id={route.id} />;
      break;
    case 'extend':
      screen = <ExtendScreen key={route.bookingId} bookingId={route.bookingId} />;
      break;
    case 'chat':
      screen = <ChatScreen key={route.bookingId} bookingId={route.bookingId} />;
      break;
    case 'bookingPhotos':
      screen = <BookingPhotosScreen key={route.bookingId} bookingId={route.bookingId} />;
      break;
    case 'receipt':
      screen = <ReceiptScreen key={`${route.bookingId}-${route.kind}`} bookingId={route.bookingId} kind={route.kind} />;
      break;
    case 'owner':
      screen = <OwnerScreen />;
      break;
    case 'insights':
      screen = <InsightsScreen />;
      break;
    case 'newCar':
      screen = <NewCarScreen />;
      break;
    case 'manageCar':
      screen = <ManageCarScreen key={route.id} id={route.id} />;
      break;
    case 'promotions':
      screen = <PromotionsScreen />;
      break;
    case 'notifications':
      screen = <NotificationsScreen onChanged={() => void refreshCounts()} />;
      break;
    case 'verify':
      screen = <VerifyScreen />;
      break;
    case 'reviews':
      screen = <ReviewsScreen onChanged={() => void refreshCounts()} />;
      break;
    case 'disputes':
      screen = <DisputesScreen />;
      break;
    case 'newDispute':
      screen = <NewDisputeScreen key={route.bookingId ?? 'new'} bookingId={route.bookingId} />;
      break;
    case 'dispute':
      screen = <DisputeScreen key={route.id} id={route.id} />;
      break;
    case 'account':
      screen = <AccountScreen />;
      break;
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
      <StatusBar style="dark" />
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 12, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surface }}>
        {nav.canGoBack ? (
          <Pressable onPress={nav.back} style={{ paddingRight: 14 }}>
            <Text style={{ color: colors.primary, fontSize: 16, fontWeight: '700' }}>‹ Back</Text>
          </Pressable>
        ) : null}
        <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, flex: 1 }}>{title}</Text>
        {route.name !== 'notifications' ? (
          <Pressable onPress={() => push({ name: 'notifications' })} style={{ paddingLeft: 14 }}>
            <Text style={{ fontSize: 20 }}>🔔</Text>
            {unread > 0 ? (
              <View
                style={{
                  position: 'absolute',
                  top: -6,
                  right: -8,
                  minWidth: 18,
                  height: 18,
                  borderRadius: 9,
                  backgroundColor: colors.danger,
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingHorizontal: 4,
                }}
              >
                <Text style={{ color: '#ffffff', fontSize: 11, fontWeight: '800' }}>{unread > 99 ? '99+' : unread}</Text>
              </View>
            ) : null}
          </Pressable>
        ) : null}
      </View>

      {toRate > 0 && route.name !== 'reviews' ? (
        <Pressable
          onPress={() => push({ name: 'reviews' })}
          style={{ backgroundColor: '#fff8e1', borderBottomWidth: 1, borderBottomColor: colors.border, padding: 10 }}
        >
          <Text style={{ color: colors.text, fontWeight: '600' }}>
            ★ {toRate} {toRate === 1 ? 'rental is' : 'rentals are'} waiting for your rating. Tap to rate.
          </Text>
        </Pressable>
      ) : null}

      <View style={{ flex: 1 }}>{screen}</View>

      <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface, paddingBottom: insets.bottom }}>
        {tabs.map(({ tab, label }) => (
          <Pressable key={tab} onPress={() => nav.goTab(tab)} style={{ flex: 1, alignItems: 'center', paddingVertical: 14 }}>
            <Text style={{ fontWeight: '700', color: tab === activeTab ? colors.primary : colors.muted }}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Root() {
  const { user, ready } = useSession();
  if (!ready) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.bg }}>
        <Spinner />
      </View>
    );
  }
  if (!user) {
    return <AuthScreen />;
  }
  return (
    <NavProvider>
      <Shell isOwner={user.roles.includes('owner')} />
    </NavProvider>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <Root />
      </SessionProvider>
    </SafeAreaProvider>
  );
}

// File: mobile/App.tsx
// END OF FILE