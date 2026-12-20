// Health checker: statistical anomaly detection with peer baselines. Separates confirmed observations from possible causes.
import { clamp, median } from './text.ts';
import { diffDays, gainOver, mad, shiftDay, type Snap } from './series.ts';
import type { VideoAnalysis } from './video-analysis.ts';

export type Severity = 'info' | 'low' | 'medium' | 'high';
export interface Finding {
  code: string; scope: 'channel' | 'video'; videoId?: string; severity: Severity; title: string;
  observed: string[];            // confirmed from stored data
  possibleCauses: string[];      // hypotheses only, never presented as fact
  investigate: string[];
  metrics: Record<string, number | string | null>;
  significance: { method: string; z: number | null };
  confidence: number;            // 0..1
}

const pctText = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(0)}%`;
const SCALE_FLOOR_REL = 0.1;

export interface DayPoint { day: string; views: number; minutes: number }

/** Compare the latest full week with the distribution of the previous 12 weeks. The newest 2 days are left out because YouTube still revises them. */
export function channelWeeklyAnomaly(rows: DayPoint[], end: string, metric: 'views' | 'minutes', minWeekly = 50): Finding | null {
  if (rows.length === 0) return null;
  const first = rows[0].day; const byDay = new Map(rows.map((r) => [r.day, r[metric]]));
  const lastEnd = shiftDay(end, -2); const sums: { start: string; end: string; sum: number }[] = [];
  for (let k = 0; k < 13; k++) {
    const wEnd = shiftDay(lastEnd, -7 * k); const wStart = shiftDay(wEnd, -6);
    if (wStart < first) break;
    let sum = 0; for (let i = 0; i < 7; i++) sum += byDay.get(shiftDay(wStart, i)) ?? 0;
    sums.push({ start: wStart, end: wEnd, sum });
  }
  const base = sums.slice(1).map((w) => w.sum);
  if (base.length < 8) return null;
  const med = median(base); if (med < (metric === 'views' ? minWeekly : minWeekly * 2)) return null;
  const scale = Math.max(1.4826 * mad(base, med), SCALE_FLOOR_REL * med, 1);
  const cur = sums[0].sum; const z = (cur - med) / scale; const rel = (cur - med) / med;
  if (Math.abs(z) < 2 || Math.abs(rel) < 0.15) return null;
  const down = z < 0; const name = metric === 'views' ? 'views' : 'watch time';
  const fmt = (n: number) => (metric === 'views' ? Math.round(n).toLocaleString('en') : `${(n / 60).toFixed(0)} hours`);
  return {
    code: down ? `channel_${metric}_decline` : `channel_${metric}_rise`, scope: 'channel',
    severity: down ? (Math.abs(z) >= 3 ? 'high' : 'medium') : 'info',
    title: down ? `Channel ${name} are unusually low` : `Channel ${name} are unusually high`,
    observed: [
      `${name[0].toUpperCase()}${name.slice(1)} in the week ${sums[0].start} to ${sums[0].end}: ${fmt(cur)}, against a typical week of ${fmt(med)} over the previous ${base.length} weeks (${pctText(rel)}).`,
      'The two most recent days were excluded because YouTube analytics are still being revised.',
    ],
    possibleCauses: [], investigate: down
      ? ['Check whether the dip is spread across all videos or caused by one.', 'Look at the traffic-source comparison for a source that dropped.', 'Compare against your upload schedule for the period.']
      : ['Find which video or traffic source drove the increase.', 'Consider whether a follow-up on the same topic makes sense.'],
    metrics: { currentWeek: cur, typicalWeek: Math.round(med), change: Number(rel.toFixed(3)), weeksCompared: base.length },
    significance: { method: 'robust z-score of weekly total vs previous weeks (median / MAD)', z: Number(z.toFixed(2)) },
    confidence: Number(clamp(0.35 + Math.min(Math.abs(z), 4) / 4 * 0.35 + Math.min(base.length, 12) / 12 * 0.3).toFixed(2)),
  };
}

export interface VideoSeries { videoId: string; title: string; type: string; snaps: Snap[] }
const LN_125 = Math.log(1.25);

/** A video's last-7-days gain versus its previous 7 days, judged against how comparable videos changed over the same dates. */
export function videoTrendFindings(series: VideoSeries[], today: string): { findings: Finding[]; evaluated: number; skipped: number } {
  const rows = series.map((s) => {
    const recent = gainOver(s.snaps, shiftDay(today, -7), today); const prev = gainOver(s.snaps, shiftDay(today, -14), shiftDay(today, -7));
    return { s, recent, prev, r: recent !== null && prev !== null && prev >= 30 ? Math.log((recent + 1) / (prev + 1)) : null };
  });
  const findings: Finding[] = []; let evaluated = 0;
  for (const row of rows) {
    if (row.r === null || row.recent === null || row.prev === null) continue;
    const peers = rows.filter((o) => o.s.videoId !== row.s.videoId && o.s.type === row.s.type && o.r !== null).map((o) => o.r as number);
    if (peers.length < 5) continue;
    evaluated++;
    const med = median(peers); const scale = Math.max(1.4826 * mad(peers, med), 0.15);
    const z = (row.r - med) / scale;
    if (Math.abs(z) < 2 || Math.abs(row.r - med) < LN_125) continue;
    const down = z < 0; const own = Math.exp(row.r) - 1; const peer = Math.exp(med) - 1;
    findings.push({
      code: down ? 'video_decline' : 'video_surge', scope: 'video', videoId: row.s.videoId,
      severity: down ? (z <= -3 ? 'high' : 'medium') : 'info',
      title: down ? 'Views are slowing faster than similar videos' : 'Views are growing faster than similar videos',
      observed: [
        `Gained about ${Math.round(row.recent).toLocaleString('en')} views in the last 7 days, versus about ${Math.round(row.prev).toLocaleString('en')} in the 7 days before (${pctText(own)}).`,
        `Comparable ${row.s.type === 'short' ? 'Shorts' : 'videos'} changed by ${pctText(peer)} over the same dates (${peers.length} compared), so natural post-upload decay is already accounted for.`,
      ],
      possibleCauses: [], investigate: down
        ? ['Review the title and description for relevance (see the content analysis).', 'Check this video\'s traffic sources for a drop in search or suggested views.', 'Look for a recent change to the title, thumbnail or description.']
        : ['Check where the extra views are coming from.', 'Consider a follow-up or related video while interest is high.'],
      metrics: { recent7d: Math.round(row.recent), previous7d: Math.round(row.prev), change: Number(own.toFixed(3)), peerChange: Number(peer.toFixed(3)), peers: peers.length },
      significance: { method: 'robust z-score of log growth ratio vs comparable videos (median / MAD)', z: Number(z.toFixed(2)) },
      confidence: Number(clamp(0.35 + Math.min(peers.length, 20) / 20 * 0.3 + Math.min(Math.abs(z), 4) / 4 * 0.35).toFixed(2)),
    });
  }
  return { findings, evaluated, skipped: series.length - evaluated };
}

const LABEL: Record<string, string> = { YT_SEARCH: 'YouTube search', RELATED_VIDEO: 'Suggested videos', BROWSE: 'Browse features', EXT_URL: 'External sources', NOTIFICATION: 'Notifications', SHORTS: 'Shorts feed', SUBSCRIBER: 'Subscriptions feed' };
const label = (c: string) => LABEL[c] ?? c.toLowerCase().replace(/_/g, ' ');
const SHIFT_CAUSE: Record<string, { down?: string; up?: string }> = {
  YT_SEARCH: { down: 'Your videos may be appearing less often in YouTube search results.', up: 'Your topics may be matching more searches.' },
  RELATED_VIDEO: { down: 'Your videos may be suggested next to other videos less often.', up: 'Your videos may be getting suggested more often.' },
  BROWSE: { down: 'Your videos may be shown less on the home page and browse surfaces.', up: 'Your videos may be featured more on the home page and browse surfaces.' },
  EXT_URL: { up: 'A link from another site or app may be sending viewers.' },
};
export interface SourcePoint { source: string; views: number }

export function trafficShiftFindings(cur: SourcePoint[], prev: SourcePoint[], scope: 'channel' | 'video', videoId?: string): Finding[] {
  const tc = cur.reduce((a, r) => a + r.views, 0); const tp = prev.reduce((a, r) => a + r.views, 0);
  if (tc < 100 || tp < 100) return [];
  const out: Finding[] = [];
  for (const src of new Set([...cur, ...prev].map((r) => r.source))) {
    const sc = (cur.find((r) => r.source === src)?.views ?? 0) / tc; const sp = (prev.find((r) => r.source === src)?.views ?? 0) / tp;
    const d = sc - sp; if (Math.abs(d) < 0.15) continue;
    const cause = SHIFT_CAUSE[src]?.[d < 0 ? 'down' : 'up'];
    out.push({
      code: 'traffic_shift', scope, videoId, severity: Math.abs(d) >= 0.25 ? 'medium' : 'low',
      title: `${label(src)} share ${d < 0 ? 'fell' : 'rose'} noticeably`,
      observed: [`${label(src)} made up ${(sc * 100).toFixed(0)}% of views this period versus ${(sp * 100).toFixed(0)}% in the previous period (${d > 0 ? '+' : ''}${(d * 100).toFixed(0)} percentage points).`, `Based on ${tc.toLocaleString('en')} and ${tp.toLocaleString('en')} views.`],
      possibleCauses: cause ? [cause] : [], investigate: ['Compare the two periods in the traffic-source chart.', 'Check whether one video accounts for most of the change.'],
      metrics: { source: src, shareNow: Number(sc.toFixed(3)), sharePrevious: Number(sp.toFixed(3)), viewsNow: tc, viewsPrevious: tp },
      significance: { method: 'change in share of views of at least 15 percentage points', z: null },
      confidence: Number(clamp(Math.min(tc, tp) / 1000, 0.3, 0.8).toFixed(2)),
    });
  }
  return out;
}

/** Flags an unusually long gap since the last upload compared with the creator's own rhythm. */
export function cadenceFinding(publishedAt: string[], now: Date, noun = 'video'): Finding | null {
  const times = publishedAt.map((p) => Date.parse(p)).sort((a, b) => a - b);
  if (times.length < 6) return null;
  const recent = times.slice(-11); const gaps = recent.slice(1).map((t, i) => (t - recent[i]) / 86_400_000);
  const typical = median(gaps); const since = (now.getTime() - times[times.length - 1]) / 86_400_000;
  if (since < Math.max(14, 2.5 * typical)) return null;
  return {
    code: 'upload_gap', scope: 'channel', severity: since >= 4 * Math.max(typical, 4) ? 'medium' : 'low', title: 'Longer than usual since your last upload',
    observed: [`It has been ${Math.round(since)} days since your last ${noun}, while your recent uploads were typically ${typical.toFixed(1)} days apart.`],
    possibleCauses: ['A long pause can reduce how often YouTube has fresh content from you to recommend (possible, not confirmed).'],
    investigate: ['Decide whether the pause is intentional.', 'If not, a smaller or Shorts upload may restart your rhythm.'],
    metrics: { daysSinceLast: Math.round(since), typicalGapDays: Number(typical.toFixed(1)) }, significance: { method: 'gap vs median of recent gaps', z: null }, confidence: 0.6,
  };
}

export function metadataFinding(videoId: string, a: VideoAnalysis): Finding | null {
  if (a.score >= 55) return null;
  const bad = a.checks.filter((c) => c.status === 'fail' || c.status === 'warn');
  return {
    code: 'weak_metadata', scope: 'video', videoId, severity: a.score < 35 ? 'medium' : 'low', title: 'Title and description could describe the video better',
    observed: [`Metadata quality score ${a.score}/100.`, ...bad.slice(0, 4).map((c) => c.detail)],
    possibleCauses: [], investigate: a.suggestions.slice(0, 4),
    metrics: { score: a.score, failing: bad.length }, significance: { method: 'rule-based checklist', z: null }, confidence: 0.7,
  };
}

/** Attach data-linked hypotheses: a channel decline plus a search/suggested drop or an upload gap becomes a *possible* explanation. */
export function correlateCauses(findings: Finding[]): Finding[] {
  const drops = findings.filter((f) => f.code === 'traffic_shift' && f.scope === 'channel' && Number(f.metrics.shareNow) < Number(f.metrics.sharePrevious));
  const gap = findings.find((f) => f.code === 'upload_gap');
  return findings.map((f) => {
    if (!/^channel_(views|minutes)_decline$/.test(f.code)) return f;
    const extra: string[] = [];
    for (const d of drops) extra.push(`The ${label(String(d.metrics.source))} share fell at the same time. If that source is where the decline comes from, that is the place to look first (possible link, not confirmed).`);
    if (gap) extra.push('There has also been a longer gap than usual between uploads (possible contributor, not confirmed).');
    return { ...f, possibleCauses: [...f.possibleCauses, ...extra] };
  });
}

export const daysBetween = diffDays;
