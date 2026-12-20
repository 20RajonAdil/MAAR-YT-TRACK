// Pure helpers for the YouTube Analytics sync. No network, no Deno globals.

export type WindowDays = 7 | 28 | 90;
export const WINDOW_OPTIONS: WindowDays[] = [7, 28, 90];
/** Daily history is fetched once for ~6 months so 7/28/90-day windows and their previous periods can all be derived from it. */
export const DAILY_HISTORY_DAYS = 180;
export const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
/** Analytics data for a day can still change for a few days after it ends. */
export const SETTLE_DAYS = 4;

export function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return isoDay(d);
}

export interface Periods {
  start: string; end: string; prevStart: string; prevEnd: string; historyStart: string; days: WindowDays;
}

/** The window always ends yesterday (UTC): today is incomplete and YouTube reports lag by roughly 1-2 days. */
export function analyticsPeriods(days: WindowDays, now: Date): Periods {
  const end = addDays(isoDay(now), -1);
  const start = addDays(end, -(days - 1));
  const prevEnd = addDays(start, -1);
  const prevStart = addDays(prevEnd, -(days - 1));
  return { start, end, prevStart, prevEnd, historyStart: addDays(end, -(DAILY_HISTORY_DAYS - 1)), days };
}

/**
 * Decide whether stored data should be re-fetched.
 * - Never fetched: yes.
 * - Fetched after the period had settled: never again (it is final).
 * - Otherwise: only when older than the TTL.
 */
export function needsRefresh(fetchedAtIso: string | null, periodEnd: string, now: Date, ttlMs = CACHE_TTL_MS): boolean {
  if (!fetchedAtIso) return true;
  const fetched = new Date(fetchedAtIso);
  if (isoDay(fetched) >= addDays(periodEnd, SETTLE_DAYS)) return false;
  return now.getTime() - fetched.getTime() > ttlMs;
}

export interface AnalyticsReportResponse {
  columnHeaders?: { name: string }[];
  rows?: (string | number)[][];
}

export type ReportRow = Record<string, string | number>;

/** Turn the API's column/row arrays into keyed objects. */
export function normalizeReport(resp: AnalyticsReportResponse): { columns: string[]; rows: ReportRow[] } {
  const columns = (resp.columnHeaders ?? []).map((c) => c.name);
  const rows = (resp.rows ?? []).map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i]])) as ReportRow);
  return { columns, rows };
}

export const DAILY_METRICS = 'views,estimatedMinutesWatched,averageViewDuration,subscribersGained,subscribersLost,likes,comments,shares';
export const BREAKDOWN_METRICS = 'views,estimatedMinutesWatched';
