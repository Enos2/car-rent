// Project: Via Nostra
// File: mobile/src/nav.tsx
// Purpose: A small navigator: it keeps a stack of screens, lets a screen open another
//          one or go back, switches between the tabs (Cars, Bookings, Owner for owners,
//          and Account), opens the notification inbox, identity verification, the
//          ratings, the disputes, the receipts, the conversation and the condition photos
//          of a booking, extending a rental, the trips summary, the saved cars, the
//          availability alerts, an owner's public profile, the pick-up hubs and the owner's
//          insights, and makes the Android back button go back one screen.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { BackHandler } from 'react-native';

export type Tab = 'cars' | 'bookings' | 'owner' | 'account';

export type Route =
  | { name: 'cars' }
  | { name: 'car'; id: string; start?: string; end?: string }
  | { name: 'ownerProfile'; id: string }
  | { name: 'hubs' }
  | { name: 'alerts' }
  | { name: 'trips' }
  | { name: 'favourites' }
  | { name: 'bookings' }
  | { name: 'booking'; id: string }
  | { name: 'extend'; bookingId: string }
  | { name: 'chat'; bookingId: string }
  | { name: 'bookingPhotos'; bookingId: string }
  | { name: 'receipt'; bookingId: string; kind: 'payment' | 'owner_statement' }
  | { name: 'owner' }
  | { name: 'insights' }
  | { name: 'newCar' }
  | { name: 'manageCar'; id: string }
  | { name: 'promotions' }
  | { name: 'notifications' }
  | { name: 'verify' }
  | { name: 'reviews' }
  | { name: 'disputes' }
  | { name: 'newDispute'; bookingId?: string }
  | { name: 'dispute'; id: string }
  | { name: 'account' };

type Nav = {
  route: Route;
  canGoBack: boolean;
  push: (route: Route) => void;
  replace: (route: Route) => void;
  back: () => void;
  goTab: (tab: Tab) => void;
};

const NavContext = createContext<Nav | null>(null);

export function NavProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<Route[]>([{ name: 'cars' }]);

  const push = useCallback((route: Route) => setStack((current) => [...current, route]), []);
  const replace = useCallback(
    (route: Route) => setStack((current) => [...current.slice(0, -1), route]),
    [],
  );
  const back = useCallback(() => setStack((current) => (current.length > 1 ? current.slice(0, -1) : current)), []);
  const goTab = useCallback((tab: Tab) => setStack([{ name: tab }]), []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stack.length > 1) {
        back();
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [stack.length, back]);

  const route = stack[stack.length - 1] ?? { name: 'cars' as const };
  const value = useMemo(
    () => ({ route, canGoBack: stack.length > 1, push, replace, back, goTab }),
    [route, stack.length, push, replace, back, goTab],
  );
  return <NavContext.Provider value={value}>{children}</NavContext.Provider>;
}

export function useNav(): Nav {
  const nav = useContext(NavContext);
  if (!nav) {
    throw new Error('useNav must be used inside NavProvider');
  }
  return nav;
}

// File: mobile/src/nav.tsx
// END OF FILE