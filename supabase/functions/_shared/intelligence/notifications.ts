// Turns engine output into in-app notifications. De-duplicated by key so nothing repeats on every run.
import type { Finding } from './health.ts';

export interface Notice { type: string; severity: 'info' | 'opportunity' | 'warning'; title: string; body: string; dedupeKey: string; data: Record<string, unknown> }
export const MAX_NOTICES_PER_RUN = 8;

/** Year-week bucket, so the same ongoing problem re-notifies at most once a week. */
export function weekBucket(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${String(Math.ceil(((t.getTime() - y0.getTime()) / 86_400_000 + 1) / 7)).padStart(2, '0')}`;
}

export function noticesFromRun(input: { findings: Finding[]; newRecs: { dedupeKey: string; title: string; priority: number; videoId: string | null }[]; videoTitles: Map<string, string>; now: Date }): Notice[] {
  const week = weekBucket(input.now); const out: Notice[] = [];
  for (const f of input.findings) {
    const title = f.videoId ? input.videoTitles.get(f.videoId) : undefined;
    if ((f.severity === 'high' || f.severity === 'medium') && f.code !== 'weak_metadata') {
      out.push({ type: 'health_warning', severity: 'warning', title: f.title, body: `${title ? `${title}: ` : ''}${f.observed[0]}`, dedupeKey: `finding:${f.code}:${f.videoId ?? 'channel'}:${week}`, data: { code: f.code, videoId: f.videoId ?? null, href: f.videoId ? `/videos/${f.videoId}` : '/health' } });
    } else if (f.code === 'video_surge' || f.code === 'channel_views_rise') {
      out.push({ type: 'opportunity', severity: 'opportunity', title: f.title, body: `${title ? `${title}: ` : ''}${f.observed[0]}`, dedupeKey: `finding:${f.code}:${f.videoId ?? 'channel'}:${week}`, data: { code: f.code, videoId: f.videoId ?? null, href: f.videoId ? `/videos/${f.videoId}` : '/analytics' } });
    }
  }
  for (const r of input.newRecs.filter((x) => x.priority >= 60)) {
    out.push({ type: 'recommendation', severity: 'opportunity', title: 'New high-priority recommendation', body: r.title, dedupeKey: `rec:${r.dedupeKey}`, data: { href: '/recommendations' } });
  }
  const rank = { warning: 0, opportunity: 1, info: 2 } as const;
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]).slice(0, MAX_NOTICES_PER_RUN);
}
