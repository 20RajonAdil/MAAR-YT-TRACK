// Pure analytics helpers. Everything here is deterministic arithmetic on stored YouTube Analytics rows.
import type { Json } from '@/integrations/supabase/types';

export interface DayRow {
  day: string;
  views: number;
  minutes: number;           // estimatedMinutesWatched
  avgViewDuration: number;   // seconds
  subsGained: number;
  subsLost: number;
  likes: number;
  comments: number;
  shares: number;
}

export interface Totals {
  views: number; watchHours: number; avgViewDuration: number; netSubscribers: number; likes: number; comments: number; shares: number;
}

export type WindowDays = 7 | 28 | 90;
export const WINDOWS: WindowDays[] = [7, 28, 90];

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);

/** Read the {columns, rows} JSON the sync function stores for the `day` dimension. */
export function parseDailySnapshot(metrics: Json | undefined): DayRow[] {
  const rows = (metrics as { rows?: Record<string, unknown>[] } | null)?.rows;
  if (!Array.isArray(rows)) return [];
  return rows
    .map((r) => ({
      day: String(r.day), views: num(r.views), minutes: num(r.estimatedMinutesWatched), avgViewDuration: num(r.averageViewDuration),
      subsGained: num(r.subscribersGained), subsLost: num(r.subscribersLost), likes: num(r.likes), comments: num(r.comments), shares: num(r.shares),
    }))
    .sort((a, b) => a.day.localeCompare(b.day));
}

/** The API omits days with no data. Fill them with zeros so windows and baselines are the right length. */
export function fillDays(rows: DayRow[], start: string, end: string): DayRow[] {
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const out: DayRow[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    out.push(byDay.get(d) ?? { day: d, views: 0, minutes: 0, avgViewDuration: 0, subsGained: 0, subsLost: 0, likes: 0, comments: 0, shares: 0 });
  }
  return out;
}

export function windowRange(end: string, days: number): { start: string; end: string } {
  return { start: addDays(end, -(days - 1)), end };
}

export function sumWindow(rows: DayRow[], start: string, end: string): Totals {
  const inRange = rows.filter((r) => r.day >= start && r.day <= end);
  const views = inRange.reduce((a, r) => a + r.views, 0);
  const minutes = inRange.reduce((a, r) => a + r.minutes, 0);
  const weighted = inRange.reduce((a, r) => a + r.avgViewDuration * r.views, 0);
  return {
    views,
    watchHours: minutes / 60,
    avgViewDuration: views > 0 ? weighted / views : 0,
    netSubscribers: inRange.reduce((a, r) => a + r.subsGained - r.subsLost, 0),
    likes: inRange.reduce((a, r) => a + r.likes, 0),
    comments: inRange.reduce((a, r) => a + r.comments, 0),
    shares: inRange.reduce((a, r) => a + r.shares, 0),
  };
}

export interface Change {
  delta: number;
  pct: number | null;          // null when the previous value is 0 (a percentage would be meaningless)
  lowVolume: boolean;          // true when either side is too small for the change to mean much
}

/** Small numbers swing wildly, so flag them instead of presenting "+300%" as a finding. */
export function change(current: number, previous: number, lowVolumeBelow = 50): Change {
  return {
    delta: current - previous,
    pct: previous === 0 ? null : ((current - previous) / Math.abs(previous)) * 100,
    lowVolume: Math.min(Math.abs(current), Math.abs(previous)) < lowVolumeBelow,
  };
}

export interface Surge { day: string; views: number; baselineMean: number; ratio: number }

/**
 * Days where views jump well above the trailing 14-day pattern.
 * A day counts as a surge start only if it is >= 2x the baseline mean, >= mean + 3 standard deviations,
 * and >= `minViews`. Consecutive surge days report only the first. This describes WHEN attention rose; it does not explain why.
 */
export function detectSurges(rows: DayRow[], minViews = 20, baselineDays = 14): Surge[] {
  const out: Surge[] = [];
  let prevWasSurge = false;
  for (let i = baselineDays; i < rows.length; i++) {
    const base = rows.slice(i - baselineDays, i).map((r) => r.views);
    const mean = base.reduce((a, b) => a + b, 0) / base.length;
    const sd = Math.sqrt(base.reduce((a, b) => a + (b - mean) ** 2, 0) / base.length);
    const v = rows[i].views;
    const isSurge = v >= Math.max(minViews, 2 * mean, mean + 3 * sd);
    if (isSurge && !prevWasSurge) out.push({ day: rows[i].day, views: v, baselineMean: mean, ratio: mean > 0 ? v / mean : Infinity });
    prevWasSurge = isSurge;
  }
  return out;
}

export interface SourceRow { source: string; views: number; minutes: number }
export interface SourceChange { source: string; current: number; previous: number; delta: number; pct: number | null }

/** Per-source change between two periods, largest absolute movement first. */
export function trafficChanges(current: SourceRow[], previous: SourceRow[]): SourceChange[] {
  const cur = new Map(current.map((r) => [r.source, r.views]));
  const prev = new Map(previous.map((r) => [r.source, r.views]));
  return [...new Set([...cur.keys(), ...prev.keys()])]
    .map((source) => {
      const c = cur.get(source) ?? 0;
      const p = prev.get(source) ?? 0;
      return { source, current: c, previous: p, delta: c - p, pct: p === 0 ? null : ((c - p) / p) * 100 };
    })
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}

/** The source that added the most views, only when total views grew and the source accounts for a real share of it. */
export function topGrowthSource(changes: SourceChange[]): { source: string; delta: number; shareOfGrowth: number } | null {
  const totalDelta = changes.reduce((a, c) => a + c.delta, 0);
  const best = changes.filter((c) => c.delta > 0).sort((a, b) => b.delta - a.delta)[0];
  if (!best || totalDelta <= 0) return null;
  const gross = changes.filter((c) => c.delta > 0).reduce((a, c) => a + c.delta, 0);
  return { source: best.source, delta: best.delta, shareOfGrowth: best.delta / gross };
}

const TRAFFIC_LABELS: Record<string, string> = {
  YT_SEARCH: 'YouTube search', RELATED_VIDEO: 'Suggested videos', BROWSE: 'Browse features', EXT_URL: 'External sources',
  NOTIFICATION: 'Notifications', PLAYLIST: 'Playlists', YT_CHANNEL: 'Channel pages', SHORTS: 'Shorts feed',
  YT_OTHER_PAGE: 'Other YouTube pages', END_SCREEN: 'End screens', ADVERTISING: 'Advertising', SUBSCRIBER: 'Subscriptions feed',
  NO_LINK_EMBEDDED: 'Embedded players', NO_LINK_OTHER: 'Direct or unknown', HASHTAGS: 'Hashtag pages', CAMPAIGN_CARD: 'Cards',
  ANNOTATION: 'Annotations', LIVE_REDIRECT: 'Live redirects', PRODUCT_PAGE: 'Product pages', SOUND_PAGE: 'Sound pages', VIDEO_REMIXES: 'Remixes',
};
export function trafficLabel(code: string): string {
  return TRAFFIC_LABELS[code] ?? code.toLowerCase().replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

const DEVICE_LABELS: Record<string, string> = {
  MOBILE: 'Mobile', DESKTOP: 'Computer', TABLET: 'Tablet', TV: 'TV', GAME_CONSOLE: 'Game console', UNKNOWN_PLATFORM: 'Unknown',
};
export const deviceLabel = (code: string) => DEVICE_LABELS[code] ?? code;

export function countryName(code: string): string {
  try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code; } catch { return code; }
}

export function formatDuration(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
