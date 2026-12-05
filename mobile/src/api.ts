// Project: Via Nostra
// File: mobile/src/api.ts
// Purpose: Talks to the Via Nostra API. It sends the login token with each request, and
//          when the API says the token ran out it swaps the refresh token for a new
//          login once (several requests at the same moment share one swap) and tries
//          again. It can also upload a file (a photo or a document). If the refresh
//          token no longer works, the person is signed out.

import { Platform } from 'react-native';
import { API_URL } from './config';
import * as store from './storage';

export type ApiError = {
  status: number;
  message: string;
  issues?: Array<{ field: string; message: string }>;
};
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };
export type UploadFile = { uri: string; name: string; mimeType: string };

const ACCESS_KEY = 'vn_access';
const REFRESH_KEY = 'vn_refresh';

let accessToken: string | null = null;
let refreshToken: string | null = null;
let onSignedOut: (() => void) | null = null;
let refreshing: Promise<boolean> | null = null;

export function setSignedOutHandler(handler: (() => void) | null): void {
  onSignedOut = handler;
}

// For showing a private picture: the login header the image request must carry.
export function authHeaders(): Record<string, string> {
  return accessToken ? { Authorization: `Bearer ${accessToken}` } : {};
}

export async function loadTokens(): Promise<boolean> {
  accessToken = await store.getItem(ACCESS_KEY);
  refreshToken = await store.getItem(REFRESH_KEY);
  return refreshToken !== null;
}

export async function saveTokens(access: string, refresh: string): Promise<void> {
  accessToken = access;
  refreshToken = refresh;
  await store.setItem(ACCESS_KEY, access);
  await store.setItem(REFRESH_KEY, refresh);
}

export async function clearTokens(): Promise<void> {
  accessToken = null;
  refreshToken = null;
  await store.deleteItem(ACCESS_KEY);
  await store.deleteItem(REFRESH_KEY);
}

type Raw = { status: number; json: any };

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function rawFetch(path: string, method: string, body: unknown, token: string | null): Promise<Raw> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: controller.signal,
    });
    return { status: response.status, json: await readJson(response) };
  } catch {
    return { status: 0, json: null };
  } finally {
    clearTimeout(timer);
  }
}

// The form is built again on every try, so a retry after a token refresh starts clean.
async function rawUpload(path: string, file: UploadFile, token: string | null): Promise<Raw> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  try {
    const form = new FormData();
    const append = form.append.bind(form) as (name: string, value: unknown, fileName?: string) => void;
    if (Platform.OS === 'web') {
      const blob = await (await fetch(file.uri)).blob();
      append('file', blob, file.name);
    } else {
      append('file', { uri: file.uri, name: file.name, type: file.mimeType });
    }
    // No Content-Type here: the phone adds it, with the boundary the server needs.
    const response = await fetch(`${API_URL}${path}`, {
      method: 'POST',
      headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: form as unknown as BodyInit,
      signal: controller.signal,
    });
    return { status: response.status, json: await readJson(response) };
  } catch {
    return { status: 0, json: null };
  } finally {
    clearTimeout(timer);
  }
}

async function refreshTokens(): Promise<boolean> {
  if (!refreshToken) {
    return false;
  }
  if (!refreshing) {
    const used = refreshToken;
    refreshing = (async () => {
      const result = await rawFetch('/auth/refresh', 'POST', { refreshToken: used }, null);
      if (result.status === 200 && result.json?.accessToken && result.json?.refreshToken) {
        await saveTokens(result.json.accessToken, result.json.refreshToken);
        return true;
      }
      // A rejected token means the login really ended. A network problem does not.
      if (result.status === 401 || result.status === 400) {
        await clearTokens();
        onSignedOut?.();
      }
      return false;
    })().finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

function toResult<T>(result: Raw): ApiResult<T> {
  if (result.status >= 200 && result.status < 300) {
    return { ok: true, data: result.json as T };
  }
  const message =
    result.status === 0
      ? 'Could not reach the server. Check your connection and that the API is running.'
      : String(result.json?.message ?? 'Something went wrong. Please try again.');
  return { ok: false, error: { status: result.status, message, issues: result.json?.issues } };
}

async function send<T>(call: (token: string | null) => Promise<Raw>, auth: boolean): Promise<ApiResult<T>> {
  let result = await call(auth ? accessToken : null);
  if (auth && result.status === 401 && refreshToken && (await refreshTokens())) {
    result = await call(accessToken);
  }
  return toResult<T>(result);
}

export function request<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {},
): Promise<ApiResult<T>> {
  const method = options.method ?? 'GET';
  return send<T>((token) => rawFetch(path, method, options.body, token), options.auth ?? true);
}

export function uploadFile<T>(path: string, file: UploadFile): Promise<ApiResult<T>> {
  return send<T>((token) => rawUpload(path, file, token), true);
}

export function describeError(error: ApiError): string {
  const issue = error.issues?.[0];
  return issue ? `${issue.field}: ${issue.message}` : error.message;
}

// File: mobile/src/api.ts
// END OF FILE