import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { HttpError } from './http.ts';
import { buildWeeklyReport, weekRange } from './intelligence/report.ts';
import type { Finding } from './intelligence/health.ts';
import { shiftDay, type Snap } from './intelligence/series.ts';
import { sendNotices } from './notify.ts';

/** Builds (or rebuilds) the report for the most recent full Monday-Sunday week and stores it. Idempotent per channel and week. */
export async function generateWeeklyReport(admin: SupabaseClient, channelId: string, userId: string, now = new Date()) {
  const { data: channel } = await admin.from('youtube_channels').select('id, title').eq('id', channelId).eq('user_id', userId).maybeSingle();
  if (!channel) throw new HttpError(404, 'Channel not found');
  const { start, end } = weekRange(now);

  const { data: dailySnap } = await admin.from('analytics_snapshots').select('metrics').eq('channel_id', channelId).eq('dimension', 'day').is('video_id', null).order('fetched_at', { ascending: false }).limit(1);
  const rawRows = (dailySnap?.[0]?.metrics as { rows?: Record<string, number | string>[] } | undefined)?.rows;
  const daily = rawRows ? rawRows.map((r) => ({ day: String(r.day), views: Number(r.views ?? 0), minutes: Number(r.estimatedMinutesWatched ?? 0), subsGained: Number(r.subscribersGained ?? 0), subsLost: Number(r.subscribersLost ?? 0) })) : null;

  const { data: stats } = await admin.from('channel_stats_snapshots').select('snapshot_date, subscribers').eq('channel_id', channelId).gte('snapshot_date', shiftDay(start, -8)).lte('snapshot_date', end);
  const { data: vids } = await admin.from('videos').select('id, title, video_type, published_at, view_count').eq('channel_id', channelId).order('published_at', { ascending: false }).limit(1000);
  const videos = (vids ?? []).map((v) => ({ id: v.id, title: v.title, type: v.video_type, publishedAt: v.published_at, views: Number(v.view_count ?? 0) }));

  const by = new Map<string, Snap[]>();
  for (let page = 0; page < 25; page++) {
    const { data } = await admin.from('video_stats_snapshots').select('video_id, snapshot_date, view_count').eq('channel_id', channelId).gte('snapshot_date', shiftDay(start, -4)).lte('snapshot_date', shiftDay(end, 1)).order('snapshot_date').range(page * 1000, page * 1000 + 999);
    for (const s of data ?? []) if (s.view_count !== null) { const a = by.get(s.video_id) ?? []; a.push({ date: s.snapshot_date, views: Number(s.view_count) }); by.set(s.video_id, a); }
    if ((data?.length ?? 0) < 1000) break;
  }

  // Traffic sources: the 7-day window whose end is closest to the report week's end (within 3 days after it).
  let traffic: { current: { source: string; views: number }[]; previous: { source: string; views: number }[] } | null = null;
  const { data: tr } = await admin.from('traffic_source_reports').select('source_type, views, period_start, period_end').eq('channel_id', channelId).eq('window_days', 7).is('video_id', null).gte('period_end', end).lte('period_end', shiftDay(end, 3)).order('period_end').limit(300);
  if (tr?.length) {
    const e = tr[0].period_end; const cur = tr.filter((t) => t.period_end === e); const prevEnd = shiftDay(cur[0].period_start, -1);
    const { data: pv } = await admin.from('traffic_source_reports').select('source_type, views').eq('channel_id', channelId).eq('window_days', 7).is('video_id', null).eq('period_end', prevEnd);
    traffic = { current: cur.map((t) => ({ source: t.source_type, views: Number(t.views) })).sort((a, b) => b.views - a.views), previous: (pv ?? []).map((t) => ({ source: t.source_type, views: Number(t.views) })) };
  }

  const { data: health } = await admin.from('channel_insights').select('payload').eq('channel_id', channelId).eq('kind', 'health').maybeSingle();
  const { data: perf } = await admin.from('video_assessments').select('findings').eq('channel_id', channelId).eq('assessment_type', 'performance').gte('created_at', `${start}T00:00:00Z`).limit(50);
  const findings = [...((health?.payload as { findings?: Finding[] } | undefined)?.findings ?? []), ...(perf ?? []).map((p) => p.findings as Finding)];
  const { data: kw } = await admin.from('keyword_research').select('seed, results, created_at').eq('channel_id', channelId).gte('created_at', `${start}T00:00:00Z`).order('created_at', { ascending: false }).limit(5);
  const { data: recs } = await admin.from('recommendations').select('title, priority_score, rationale').eq('channel_id', channelId).eq('status', 'open').order('priority_score', { ascending: false }).limit(3);

  const content = buildWeeklyReport({
    periodStart: start, periodEnd: end, daily, stats: (stats ?? []).map((s) => ({ date: s.snapshot_date, subscribers: s.subscribers === null ? null : Number(s.subscribers) })),
    videos, series: [...by].map(([videoId, snaps]) => ({ videoId, snaps })), traffic, findings,
    keywords: (kw ?? []).map((k) => ({ seed: k.seed, createdAt: k.created_at, top: (k.results as { phrase: string; score: number; confidence: number }[]) ?? [] })),
    recs: (recs ?? []).map((r) => ({ title: r.title, priority: r.priority_score ?? 0, rationale: r.rationale })),
  });
  const { error } = await admin.from('weekly_reports').upsert({ user_id: userId, channel_id: channelId, period_start: start, period_end: end, content }, { onConflict: 'channel_id,period_start' });
  if (error) throw new HttpError(500, 'Failed to store the report');
  await sendNotices(admin, userId, channelId, [{ type: 'report', severity: 'info', title: 'Your weekly report is ready', body: content.headline, dedupeKey: `report:${channelId}:${start}`, data: { href: '/reports' } }]);
  return { periodStart: start, periodEnd: end };
}
