// Weekly report builder. Pure: given stored data for one week, returns sections that say plainly when data is missing.
import type { Finding } from './health.ts';
import { gainOver, shiftDay, type Snap } from './series.ts';

export interface ReportInput {
  periodStart: string; periodEnd: string;                                   // Monday..Sunday (UTC)
  daily: { day: string; views: number; minutes: number; subsGained: number; subsLost: number }[] | null;
  stats: { date: string; subscribers: number | null }[];
  videos: { id: string; title: string; type: string; publishedAt: string | null; views: number }[];
  series: { videoId: string; snaps: Snap[] }[];
  traffic: { current: { source: string; views: number }[]; previous: { source: string; views: number }[] } | null;
  findings: Finding[];
  keywords: { seed: string; createdAt: string; top: { phrase: string; score: number; confidence: number }[] }[];
  recs: { title: string; priority: number; rationale: string }[];
}
interface Section { available: boolean; note?: string }
export interface WeeklyReport {
  periodStart: string; periodEnd: string; headline: string;
  summary: Section & { views?: Pair; watchHours?: Pair; netSubscribers?: Pair };
  subscribers: Section & { start?: number; end?: number; change?: number };
  uploads: Section & { videos?: { id: string; title: string; type: string; views: number }[] };
  topVideos: Section & { videos?: { id: string; title: string; gain: number }[] };
  traffic: Section & { sources?: { source: string; views: number; share: number; previousShare: number | null }[] };
  unusual: Section & { findings?: { title: string; severity: string; observed: string; videoId?: string }[] };
  keywords: Section & { items?: { phrase: string; score: number; seed: string }[] };
  recommendations: Section & { items?: { title: string; priority: number; rationale: string }[] };
}
interface Pair { current: number; previous: number; changePct: number | null }

const sum = (rows: { day: string }[], from: string, to: string, f: (r: never) => number) => rows.filter((r) => r.day >= from && r.day <= to).reduce((a, r) => a + f(r as never), 0);
const pair = (c: number, p: number): Pair => ({ current: Math.round(c * 10) / 10, previous: Math.round(p * 10) / 10, changePct: p === 0 ? null : Math.round(((c - p) / p) * 1000) / 10 });

export function weekRange(now: Date): { start: string; end: string } {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dow = d.getUTCDay() || 7;                            // Mon=1..Sun=7
  const thisMonday = new Date(d.getTime() - (dow - 1) * 86_400_000).toISOString().slice(0, 10);
  return { start: shiftDay(thisMonday, -7), end: shiftDay(thisMonday, -1) };
}

export function buildWeeklyReport(i: ReportInput): WeeklyReport {
  const prevStart = shiftDay(i.periodStart, -7); const prevEnd = shiftDay(i.periodStart, -1);
  const r: WeeklyReport = {
    periodStart: i.periodStart, periodEnd: i.periodEnd, headline: '',
    summary: { available: false, note: 'No analytics data was stored for this week. Open the Analytics page to fetch it.' },
    subscribers: { available: false, note: 'Not enough subscriber snapshots stored for this week.' },
    uploads: { available: true }, topVideos: { available: false, note: 'Needs view counters from at least two syncs during the week.' },
    traffic: { available: false, note: 'No traffic-source data stored for this period.' },
    unusual: { available: true, findings: [] }, keywords: { available: false, note: 'No keyword research was done recently.' },
    recommendations: { available: false, note: 'No open recommendations. Press Update insights.' },
  };

  if (i.daily && i.daily.some((d) => d.day >= i.periodStart && d.day <= i.periodEnd)) {
    const views = pair(sum(i.daily, i.periodStart, i.periodEnd, (x: { views: number }) => x.views), sum(i.daily, prevStart, prevEnd, (x: { views: number }) => x.views));
    const watch = pair(sum(i.daily, i.periodStart, i.periodEnd, (x: { minutes: number }) => x.minutes) / 60, sum(i.daily, prevStart, prevEnd, (x: { minutes: number }) => x.minutes) / 60);
    const net = (a: string, b: string) => sum(i.daily!, a, b, (x: { subsGained: number }) => x.subsGained) - sum(i.daily!, a, b, (x: { subsLost: number }) => x.subsLost);
    r.summary = { available: true, views, watchHours: watch, netSubscribers: pair(net(i.periodStart, i.periodEnd), net(prevStart, prevEnd)) };
    r.headline = `Views were ${Math.round(views.current).toLocaleString('en')}${views.changePct === null ? '' : `, ${views.changePct >= 0 ? 'up' : 'down'} ${Math.abs(views.changePct)}% on the previous week`}.`;
  } else r.headline = 'Not enough analytics data was stored for this week to summarise performance.';

  const last = (d: string) => [...i.stats].filter((s) => s.date <= d && s.subscribers !== null).sort((a, b) => b.date.localeCompare(a.date))[0];
  const a = last(prevEnd); const b = last(i.periodEnd);
  if (a && b && b.date > a.date) r.subscribers = { available: true, start: a.subscribers!, end: b.subscribers!, change: b.subscribers! - a.subscribers! };

  const published = i.videos.filter((v) => v.publishedAt && v.publishedAt.slice(0, 10) >= i.periodStart && v.publishedAt.slice(0, 10) <= i.periodEnd);
  r.uploads = { available: true, videos: published.map((v) => ({ id: v.id, title: v.title, type: v.type, views: v.views })), note: published.length === 0 ? 'No uploads this week.' : undefined };

  const titleOf = new Map(i.videos.map((v) => [v.id, v.title]));
  const gains = i.series.map((s) => ({ id: s.videoId, gain: gainOver(s.snaps, prevEnd, i.periodEnd) })).filter((g): g is { id: string; gain: number } => g.gain !== null && g.gain > 0)
    .sort((x, y) => y.gain - x.gain).slice(0, 5);
  if (gains.length) r.topVideos = { available: true, videos: gains.map((g) => ({ id: g.id, title: titleOf.get(g.id) ?? 'Video', gain: Math.round(g.gain) })) };

  if (i.traffic && i.traffic.current.length) {
    const tc = i.traffic.current.reduce((x, s) => x + s.views, 0) || 1; const tp = i.traffic.previous.reduce((x, s) => x + s.views, 0);
    r.traffic = { available: true, sources: i.traffic.current.slice(0, 6).map((s) => ({ source: s.source, views: s.views, share: s.views / tc, previousShare: tp ? (i.traffic!.previous.find((p) => p.source === s.source)?.views ?? 0) / tp : null })) };
  }
  const notable = i.findings.filter((f) => f.severity !== 'low').slice(0, 5);
  r.unusual = { available: true, findings: notable.map((f) => ({ title: f.title, severity: f.severity, observed: f.observed[0], videoId: f.videoId })), note: notable.length === 0 ? 'Nothing unusual detected.' : undefined };
  const kw = i.keywords.flatMap((k) => k.top.filter((t) => t.score >= 55 && t.confidence >= 0.5).map((t) => ({ phrase: t.phrase, score: t.score, seed: k.seed }))).sort((x, y) => y.score - x.score).slice(0, 3);
  if (kw.length) r.keywords = { available: true, items: kw };
  if (i.recs.length) r.recommendations = { available: true, items: i.recs.slice(0, 3) };
  return r;
}
