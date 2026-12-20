import { HttpError, requireEnv } from './http.ts';

export const SCOPE_YT_READONLY = 'https://www.googleapis.com/auth/youtube.readonly';
export const SCOPE_YT_ANALYTICS = 'https://www.googleapis.com/auth/yt-analytics.readonly';

export function redirectUri(): string {
  return `${requireEnv('SUPABASE_URL')}/functions/v1/youtube-oauth-callback`;
}

export function buildAuthUrl(state: string): string {
  const p = new URLSearchParams({
    client_id: requireEnv('GOOGLE_CLIENT_ID'),
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: [SCOPE_YT_READONLY, SCOPE_YT_ANALYTICS].join(' '),
    access_type: 'offline',            // needed to receive a refresh token
    prompt: 'consent',                 // always re-issue a refresh token
    include_granted_scopes: 'true',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

export interface TokenResponse {
  access_token: string; expires_in: number; refresh_token?: string; scope: string; token_type: string;
}

async function tokenRequest(params: Record<string, string>): Promise<Response> {
  return fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: requireEnv('GOOGLE_CLIENT_ID'),
      client_secret: requireEnv('GOOGLE_CLIENT_SECRET'),
      ...params,
    }),
  });
}

export async function exchangeCode(code: string): Promise<TokenResponse> {
  const res = await tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: redirectUri() });
  if (!res.ok) throw new HttpError(400, 'Google rejected the authorisation code');
  return await res.json();
}

export class TokenRevokedError extends Error {}

export async function refreshAccessToken(refreshToken: string): Promise<{ access_token: string; expires_in: number }> {
  const res = await tokenRequest({ refresh_token: refreshToken, grant_type: 'refresh_token' });
  if (res.ok) return await res.json();
  const body = await res.json().catch(() => ({}));
  if (body?.error === 'invalid_grant') throw new TokenRevokedError('Google access was revoked or expired');
  throw new HttpError(502, 'Could not refresh Google access');
}

/** Best-effort revocation at Google. Returns whether Google confirmed it. */
export async function revokeToken(token: string): Promise<boolean> {
  try {
    const res = await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
