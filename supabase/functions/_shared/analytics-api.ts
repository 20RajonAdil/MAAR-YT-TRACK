import { HttpError } from './http.ts';
import { AuthExpiredError, QuotaExceededError } from './youtube-api.ts';
import type { AnalyticsReportResponse } from './analytics-logic.ts';

export class AnalyticsForbiddenError extends Error {}

/** One YouTube Analytics API v2 report for the authorised channel. */
export async function queryReport(accessToken: string, params: Record<string, string>): Promise<AnalyticsReportResponse> {
  const qs = new URLSearchParams({ ids: 'channel==MINE', ...params });
  const res = await fetch(`https://youtubeanalytics.googleapis.com/v2/reports?${qs}`, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
  });
  if (res.ok) return await res.json();

  const body = await res.json().catch(() => ({}));
  const reason: string | undefined = body?.error?.errors?.[0]?.reason;
  if (res.status === 401) throw new AuthExpiredError('access token rejected');
  if (res.status === 403 && (reason === 'quotaExceeded' || reason === 'rateLimitExceeded')) throw new QuotaExceededError('Analytics quota exceeded');
  if (res.status === 403) throw new AnalyticsForbiddenError(reason ?? 'forbidden');
  if (res.status === 429) throw new QuotaExceededError('Analytics rate limited');
  throw new HttpError(502, `YouTube Analytics API error (${res.status}${reason ? `: ${reason}` : ''})`);
}
