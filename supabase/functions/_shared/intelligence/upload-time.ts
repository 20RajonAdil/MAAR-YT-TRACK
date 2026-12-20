// Upload-time analysis from the creator's own publishing history. Describes past patterns; never promises results.
import { clamp } from './text.ts';

export type Confidence = 'high' | 'medium' | 'low' | 'insufficient';
export interface UploadVideo { publishedAt: string; views: number; type: string }

export const BLOCKS = [
  { id: 'late', label: 'Late night (00:00–05:00)', from: 0, to: 5 },
  { id: 'morning', label: 'Morning (05:00–11:00)', from: 5, to: 11 },
  { id: 'midday', label: 'Midday (11:00–15:00)', from: 11, to: 15 },
  { id: 'afternoon', label: 'Afternoon (15:00–19:00)', from: 15, to: 19 },
  { id: 'evening', label: 'Evening (19:00–24:00)', from: 19, to: 24 },
] as const;
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const MIN_TOTAL = 15; const MIN_AGE_DAYS = 14; const WINDOW = 5; const PRIOR = 3;

export function localParts(iso: string, timeZone: string): { weekday: number; hour: number } {
  const fmt = (tz: string) => new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(iso));
  let parts: Intl.DateTimeFormatPart[];
  try { parts = fmt(timeZone); } catch { parts = fmt('UTC'); }
  const wd = parts.find((p) => p.type === 'weekday')?.value ?? 'Sun';
  return { weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(wd), hour: Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24 };
}
const blockOf = (hour: number) => BLOCKS.find((b) => hour >= b.from && hour < b.to)!.id;

/** Percentile (0..1) of each video's views among its ~10 nearest uploads in time, which cancels out channel growth and ageing. */
export function localPerformance(sortedViews: number[]): number[] {
  return sortedViews.map((v, i) => {
    const lo = Math.max(0, i - WINDOW); const hi = Math.min(sortedViews.length - 1, i + WINDOW);
    let less = 0; let equal = 0;
    for (let j = lo; j <= hi; j++) { if (j === i) continue; if (sortedViews[j] < v) less++; else if (sortedViews[j] === v) equal++; }
    return (less + 0.5 * (equal + 1)) / (hi - lo + 1);
  });
}

interface Group { n: number; sum: number }
export interface Stat { key: string; label: string; n: number; meanPerformance: number; shrunk: number; z: number; confidence: Confidence }
export interface Window { weekday: string; block: string; label: string; n: number; meanPerformance: number; confidence: Confidence; why: string }
export interface UploadTimeResult {
  type: string; sampleSize: number; confidence: Confidence; windows: Window[]; weekdays: Stat[]; blocks: Stat[]; message: string; disclaimer: string;
}
const DISCLAIMER = 'Based on your own past uploads. Timing is one of many factors and no upload time guarantees views.';

function cellConfidence(n: number, z: number): Confidence {
  if (n >= 6 && z >= 2) return 'high';
  if (n >= 4 && z >= 1.3) return 'medium';
  return 'low';
}
const mkStat = (key: string, label: string, g: Group): Stat => {
  const mean = g.n ? g.sum / g.n : 0.5;
  const z = g.n ? (mean - 0.5) / (0.289 / Math.sqrt(g.n)) : 0;
  return { key, label, n: g.n, meanPerformance: Number(mean.toFixed(3)), shrunk: Number(((g.sum + PRIOR * 0.5) / (g.n + PRIOR)).toFixed(3)), z: Number(z.toFixed(2)), confidence: cellConfidence(g.n, z) };
};

export function analyzeUploadTimes(videos: UploadVideo[], type: string, timeZone: string, now: Date): UploadTimeResult {
  const mature = videos.filter((v) => v.type === type && now.getTime() - Date.parse(v.publishedAt) >= MIN_AGE_DAYS * 86_400_000)
    .sort((a, b) => Date.parse(a.publishedAt) - Date.parse(b.publishedAt));
  const base = { type, sampleSize: mature.length, windows: [] as Window[], weekdays: [] as Stat[], blocks: [] as Stat[], disclaimer: DISCLAIMER };
  if (mature.length < MIN_TOTAL) {
    return { ...base, confidence: 'insufficient', message: `Needs at least ${MIN_TOTAL} published ${type === 'short' ? 'Shorts' : 'long-form videos'} older than ${MIN_AGE_DAYS} days; you have ${mature.length}. Recommendations appear as your history grows.` };
  }
  const perf = localPerformance(mature.map((v) => v.views));
  const byDay = new Map<number, Group>(); const byBlock = new Map<string, Group>(); const byCell = new Map<string, Group & { wd: number; block: string }>();
  const bump = <K>(m: Map<K, Group>, k: K, p: number) => { const g = m.get(k) ?? { n: 0, sum: 0 }; g.n++; g.sum += p; m.set(k, g); };
  mature.forEach((v, i) => {
    const { weekday, hour } = localParts(v.publishedAt, timeZone); const block = blockOf(hour);
    bump(byDay, weekday, perf[i]); bump(byBlock, block, perf[i]);
    const ck = `${weekday}|${block}`; const c = byCell.get(ck) ?? { n: 0, sum: 0, wd: weekday, block }; c.n++; c.sum += perf[i]; byCell.set(ck, c);
  });
  const weekdays = WEEKDAYS.map((d, i) => mkStat(String(i), d, byDay.get(i) ?? { n: 0, sum: 0 })).sort((a, b) => b.shrunk - a.shrunk);
  const blocks = BLOCKS.map((b) => mkStat(b.id, b.label, byBlock.get(b.id) ?? { n: 0, sum: 0 })).sort((a, b) => b.shrunk - a.shrunk);

  const windows: Window[] = [...byCell.values()].filter((c) => c.n >= 3)
    .map((c) => ({ c, s: mkStat('', '', c) })).sort((a, b) => b.s.shrunk - a.s.shrunk).slice(0, 3)
    .map(({ c, s }) => {
      const blockLabel = BLOCKS.find((b) => b.id === c.block)!.label;
      const conf: Confidence = mature.length < 40 && s.confidence === 'high' ? 'medium' : s.confidence;
      return {
        weekday: WEEKDAYS[c.wd], block: blockLabel, label: `${WEEKDAYS[c.wd]}, ${blockLabel}`, n: c.n, meanPerformance: s.meanPerformance, confidence: conf,
        why: `Your ${c.n} uploads in this slot ranked, on average, higher than ${Math.round(s.meanPerformance * 100)}% of the videos published around the same time. ${conf === 'low' ? 'The sample is small, so treat this as a hint.' : ''}`.trim(),
      };
    });
  const best = windows[0];
  const confidence: Confidence = !best ? 'low' : best.confidence;
  return {
    ...base, weekdays, blocks, windows, confidence,
    message: best ? `Your strongest historical slot is ${best.label}, with ${best.confidence} confidence from ${best.n} uploads.` : 'No time slot has enough uploads yet to compare.',
  };
}

/** Share of views by weekday from analytics daily rows (audience activity by day; hourly data is not available from the API). */
export function weekdayAudience(rows: { day: string; views: number }[]): { weekday: string; share: number }[] {
  const totals = Array(7).fill(0) as number[]; const days = Array(7).fill(0) as number[];
  for (const r of rows) { const w = new Date(`${r.day}T00:00:00Z`).getUTCDay(); totals[w] += r.views; days[w]++; }
  const avg = totals.map((t, i) => (days[i] ? t / days[i] : 0)); const sum = avg.reduce((a, b) => a + b, 0) || 1;
  return WEEKDAYS.map((weekday, i) => ({ weekday, share: Number(clamp(avg[i] / sum).toFixed(3)) }));
}
