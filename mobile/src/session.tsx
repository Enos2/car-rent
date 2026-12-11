// Project: Via Nostra
// File: mobile/src/session.tsx
// Purpose: Knows who is logged in. It loads the saved login when the app opens, signs
//          people up and in (with the two-factor code step), tells the API which device
//          this is so the login can be listed and ended, can fetch the person's latest
//          details (for example after their verification was approved), and logs out
//          (which also turns off push notifications for this phone).

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { clearTokens, describeError, loadTokens, request, saveTokens, setSignedOutHandler } from './api';
import { disablePush } from './push';

export type User = {
  id: string;
  email: string;
  fullName: string;
  roles: string[];
  verificationStatus: string;
  emailVerified: boolean;
};

type AuthData = { accessToken: string; refreshToken?: string; user: User };

export type LoginResult =
  | { kind: 'ok' }
  | { kind: 'mfa'; mfaToken: string }
  | { kind: 'error'; message: string };

type Session = {
  user: User | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  verifyMfa: (mfaToken: string, code: string) => Promise<LoginResult>;
  register: (input: { fullName: string; email: string; password: string }) => Promise<LoginResult>;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
};

const SessionContext = createContext<Session | null>(null);

function deviceInfo() {
  const platform = Platform.OS === 'ios' || Platform.OS === 'android' || Platform.OS === 'web' ? Platform.OS : 'other';
  return { name: `Via Nostra app (${platform})`, platform };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setSignedOutHandler(() => setUser(null));
    let alive = true;
    (async () => {
      if (await loadTokens()) {
        const me = await request<{ user: User }>('/auth/me');
        if (alive && me.ok) {
          setUser(me.data.user);
        }
      }
      if (alive) {
        setReady(true);
      }
    })();
    return () => {
      alive = false;
      setSignedOutHandler(null);
    };
  }, []);

  const finish = useCallback(async (data: AuthData): Promise<LoginResult> => {
    if (!data.refreshToken) {
      return { kind: 'error', message: 'The server did not start a session. Please try again.' };
    }
    await saveTokens(data.accessToken, data.refreshToken);
    setUser(data.user);
    return { kind: 'ok' };
  }, []);

  const login = useCallback(
    async (email: string, password: string): Promise<LoginResult> => {
      const result = await request<AuthData | { mfaRequired: true; mfaToken: string }>('/auth/login', {
        method: 'POST',
        auth: false,
        body: { email: email.trim(), password, device: deviceInfo() },
      });
      if (!result.ok) {
        return { kind: 'error', message: describeError(result.error) };
      }
      if ('mfaRequired' in result.data) {
        return { kind: 'mfa', mfaToken: result.data.mfaToken };
      }
      return finish(result.data);
    },
    [finish],
  );

  const verifyMfa = useCallback(
    async (mfaToken: string, code: string): Promise<LoginResult> => {
      const result = await request<AuthData>('/auth/mfa/verify', {
        method: 'POST',
        auth: false,
        body: { mfaToken, code: code.trim(), device: deviceInfo() },
      });
      if (!result.ok) {
        return { kind: 'error', message: describeError(result.error) };
      }
      return finish(result.data);
    },
    [finish],
  );

  const register = useCallback(
    async (input: { fullName: string; email: string; password: string }): Promise<LoginResult> => {
      const result = await request<AuthData>('/auth/register', {
        method: 'POST',
        auth: false,
        body: {
          email: input.email.trim(),
          password: input.password,
          fullName: input.fullName.trim(),
          accountType: 'individual',
          roles: ['renter'],
          acceptTerms: true,
          device: deviceInfo(),
        },
      });
      if (!result.ok) {
        return { kind: 'error', message: describeError(result.error) };
      }
      return finish(result.data);
    },
    [finish],
  );

  // Fetches the person's latest details. A failure keeps what is already shown.
  const refresh = useCallback(async () => {
    const me = await request<{ user: User }>('/auth/me');
    if (me.ok) {
      setUser(me.data.user);
    }
  }, []);

  const logout = useCallback(async () => {
    await disablePush().catch(() => undefined);
    await request('/auth/logout', { method: 'POST' });
    await clearTokens();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, ready, login, verifyMfa, register, refresh, logout }),
    [user, ready, login, verifyMfa, register, refresh, logout],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) {
    throw new Error('useSession must be used inside SessionProvider');
  }
  return session;
}

// File: mobile/src/session.tsx
// END OF FILE