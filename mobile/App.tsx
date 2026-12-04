// Project: Via Nostra
// File: mobile/App.tsx
// Purpose: The start of the app: sets up the login and the navigation, shows the login
//          screen to people who are not logged in, and otherwise the main screens with
//          a header, a back button and the three tabs: Cars, Bookings and Account.

import { StatusBar } from 'expo-status-bar';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { NavProvider, useNav, type Tab } from './src/nav';
import AccountScreen from './src/screens/AccountScreen';
import AuthScreen from './src/screens/AuthScreen';
import BookingScreen from './src/screens/BookingScreen';
import BookingsScreen from './src/screens/BookingsScreen';
import CarScreen from './src/screens/CarScreen';
import CarsScreen from './src/screens/CarsScreen';
import { SessionProvider, useSession } from './src/session';
import { colors } from './src/theme';
import { Spinner } from './src/ui';

const TABS: Array<{ tab: Tab; label: string }> = [
  { tab: 'cars', label: 'Cars' },
  { tab: 'bookings', label: 'Bookings' },
  { tab: 'account', label: 'Account' },
];

function Shell() {
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const { route } = nav;
  const activeTab: Tab = route.name === 'car' ? 'cars' : route.name === 'booking' ? 'bookings' : route.name;
  const title = { cars: 'Cars', car: 'Car', bookings: 'My bookings', booking: 'Booking', account: 'Account' }[route.name];

  let screen;
  switch (route.name) {
    case 'cars':
      screen = <CarsScreen />;
      break;
    case 'car':
      screen = <CarScreen key={route.id} id={route.id} start={route.start} end={route.end} />;
      break;
    case 'bookings':
      screen = <BookingsScreen />;
      break;
    case 'booking':
      screen = <BookingScreen key={route.id} id={route.id} />;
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
        <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>{title}</Text>
      </View>

      <View style={{ flex: 1 }}>{screen}</View>

      <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface, paddingBottom: insets.bottom }}>
        {TABS.map(({ tab, label }) => (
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
      <Shell />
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