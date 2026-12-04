// Project: Via Nostra
// File: mobile/src/config.ts
// Purpose: The addresses the app talks to: the Via Nostra API and the website. They come
//          from mobile/.env.local, so a phone on your Wi-Fi can reach your computer.

declare const process: { env: Record<string, string | undefined> };

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1').replace(/\/+$/, '');
export const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? 'http://localhost:3000').replace(/\/+$/, '');

// File: mobile/src/config.ts
// END OF FILE