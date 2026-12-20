// Date and cumulative-counter helpers shared by the health checker and the learning loop.
const DAY_MS = 86_400_000;
export const toDay = (iso: string) => iso.slice(0, 10);
export const diffDays = (a: string, b: string) => Math.round((Date.parse(`${toDay(b)}T00:00:00Z`) - Date.parse(`${toDay(a)}T00:00:00Z`)) / DAY_MS);
export function shiftDay(iso: string, n: number): string {
  return new Date(Date.parse(`${toDay(iso)}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

export interface Snap { date: string; views: number }

function atOrBefore(snaps: Snap[], target: string, tolerance: number): Snap | null {
  let best: Snap | null = null;
  for (const s of snaps) if (s.date <= target && (!best || s.date > best.date)) best = s;
  return best && diffDays(best.date, target) <= tolerance ? best : null;
}

/**
 * Views gained between two dates, from cumulative counters captured at (possibly irregular) sync dates.
 * Uses the nearest snapshots at or before each date (within `tolerance` days) and scales to the requested span.
 * Returns null when the history does not cover the window.
 */
export function gainOver(snaps: Snap[], from: string, to: string, tolerance = 4): number | null {
  const a = atOrBefore(snaps, from, tolerance);
  const b = atOrBefore(snaps, to, tolerance);
  if (!a || !b || b.date <= a.date) return null;
  return ((b.views - a.views) / diffDays(a.date, b.date)) * diffDays(from, to);
}

export function mad(values: number[], med: number): number {
  const dev = values.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
  if (dev.length === 0) return 0;
  const m = Math.floor(dev.length / 2);
  return dev.length % 2 ? dev[m] : (dev[m - 1] + dev[m]) / 2;
}
