// Loads only the stored data the recognised intent needs. Everything is scoped to the signed-in user's channel.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type { AssistantContext, Parsed, VideoLite, VideoRef } from './intelligence/assistant.ts';
import type { Finding } from './intelligence/health.ts';
import type { UploadTimeResult } from './intelligence/upload-time.ts';
import type { KeywordCandidate } from './intelligence/keywords.ts';
import type { VideoAnalysis } from './intelligence/video-analysis.ts';
import { gainOver, shiftDay } from './intelligence/series.ts';

export async function loadVideoList(admin: SupabaseClient, channelId: string) {
  const { data } = await admin.from('videos').select('id, yt_video_id, title, video_type, view_count, published_at').eq('channel_id', channelId).order('published_at', { ascending: false }).limit(1000);
  return data ?? [];
}

export async function loadContext(admin: SupabaseClient, userId: string, channelId: string, p: Parsed, ref: VideoRef, rows: Awaited<ReturnType<typeof loadVideoList>>): Promise<AssistantContext> {
  const { data: ch } = await admin.from('youtube_channels').select('title, subscriber_count, hidden_subscriber_count, view_count, video_count, last_synced_at, analytics_authorized').eq('id', channelId).eq('user_id', userId).single();
  const videos: VideoLite[] = rows.map((v) => ({ id: v.id, title: v.title, type: v.video_type, views: Number(v.view_count ?? 0), publishedAt: v.published_at }));
  const ctx: AssistantContext = {
    channel: { title: ch?.title ?? '', subscribers: ch?.subscriber_count ?? null, subscribersHidden: Boolean(ch?.hidden_subscriber_count), totalViews: ch?.view_count ?? null, videoCount: ch?.video_count ?? null, lastSyncedAt: ch?.last_synced_at ?? null, analyticsAuthorized: Boolean(ch?.analytics_authorized) },
    videos, daily: null, traffic: null, topVideos: null, health: null, recs: [], upload: {}, keywords: null, video: null,
  };
  const i = p.intent;

  if (i === 'change' || i === 'subscribers') {
    const { data } = await admin.from('analytics_snapshots').select('metrics, period_end, fetched_at').eq('channel_id', channelId).eq('dimension', 'day').is('video_id', null).order('fetched_at', { ascending: false }).limit(1);
    const snap = data?.[0];
    if (snap) ctx.daily = { end: snap.period_end, fetchedAt: snap.fetched_at, rows: ((snap.metrics as { rows?: Record<string, number | string>[] }).rows ?? []).map((r) => ({ day: String(r.day), views: Number(r.views ?? 0), minutes: Number(r.estimatedMinutesWatched ?? 0), subsGained: Number(r.subscribersGained ?? 0), subsLost: Number(r.subscribersLost ?? 0) })) };
  }
  if (i === 'traffic' || (i === 'change' && ref.kind !== 'found')) {
    for (const days of [p.days, 28, 7, 90]) {
      const { data } = await admin.from('traffic_source_reports').select('source_type, views, period_start, period_end, fetched_at').eq('channel_id', channelId).eq('window_days', days).is('video_id', null).order('period_end', { ascending: false }).limit(300);
      if (data?.length) {
        const end = data[0].period_end; const cur = data.filter((t) => t.period_end === end); const prevEnd = shiftDay(cur[0].period_start, -1);
        ctx.traffic = { days, fetchedAt: cur[0].fetched_at, current: cur.map((t) => ({ source: t.source_type, views: Number(t.views) })), previous: data.filter((t) => t.period_end === prevEnd).map((t) => ({ source: t.source_type, views: Number(t.views) })) };
        break;
      }
    }
  }
  if (i === 'best_video') {
    const { data } = await admin.from('analytics_snapshots').select('metrics').eq('channel_id', channelId).eq('dimension', 'video').eq('window_days', 28).is('video_id', null).order('period_end', { ascending: false }).limit(1);
    const byYt = new Map(rows.map((v) => [v.yt_video_id, v]));
    const list = ((data?.[0]?.metrics as { rows?: Record<string, number | string>[] } | undefined)?.rows ?? []).map((r) => { const v = byYt.get(String(r.video)); return { videoId: v?.id ?? null, title: v?.title ?? null, views: Number(r.views ?? 0) }; });
    if (list.length) ctx.topVideos = list;
  }
  if (i === 'change' || i === 'improvements') {
    const { data } = await admin.from('channel_insights').select('payload, computed_at').eq('channel_id', channelId).eq('kind', 'health').maybeSingle();
    if (data) ctx.health = { findings: (data.payload as { findings: Finding[] }).findings ?? [], computedAt: data.computed_at };
  }
  if (i === 'improvements') {
    const { data } = await admin.from('recommendations').select('title, priority_score, rationale').eq('channel_id', channelId).eq('status', 'open').order('priority_score', { ascending: false }).limit(3);
    ctx.recs = (data ?? []).map((r) => ({ title: r.title, priority: r.priority_score ?? 0, rationale: r.rationale }));
  }
  if (i === 'upload_time') {
    const { data } = await admin.from('channel_insights').select('kind, payload').eq('channel_id', channelId).in('kind', ['upload_time:long', 'upload_time:short']);
    for (const d of data ?? []) ctx.upload[d.kind.split(':')[1]] = d.payload as UploadTimeResult;
  }
  if (i === 'keywords') {
    const { data } = await admin.from('keyword_research').select('seed, results, created_at').eq('user_id', userId).eq('channel_id', channelId).order('created_at', { ascending: false }).limit(1);
    if (data?.[0]) ctx.keywords = { seed: data[0].seed, createdAt: data[0].created_at, top: (data[0].results as KeywordCandidate[]) ?? [] };
  }
  if (ref.kind === 'found' && (i === 'change' || i === 'video_improve')) {
    const id = ref.video.id; const row = rows.find((r) => r.id === id);
    const { data: detail } = await admin.from('videos').select('like_count, comment_count').eq('id', id).maybeSingle();
    const { data: ass } = await admin.from('video_assessments').select('assessment_type, findings, created_at').eq('video_id', id).order('created_at', { ascending: false }).limit(20);
    const meta = ass?.find((a) => a.assessment_type === 'metadata');
    const seen = new Set<string>();
    const findings = (ass ?? []).filter((a) => a.assessment_type === 'performance').map((a) => a.findings as Finding).filter((f) => !seen.has(f.code) && seen.add(f.code));
    const { data: snaps } = await admin.from('video_stats_snapshots').select('snapshot_date, view_count').eq('video_id', id).order('snapshot_date').limit(200);
    const series = (snaps ?? []).filter((s) => s.view_count !== null).map((s) => ({ date: s.snapshot_date, views: Number(s.view_count) }));
    const today = series.length ? series[series.length - 1].date : null;
    ctx.video = {
      id, title: ref.video.title, type: ref.video.type, views: ref.video.views, likes: detail?.like_count ?? null, comments: detail?.comment_count ?? null, publishedAt: row?.published_at ?? null,
      gain7: today ? gainOver(series, shiftDay(today, -7), today) : null, prev7: today ? gainOver(series, shiftDay(today, -14), shiftDay(today, -7)) : null,
      snapshotDays: series.length, analysis: (meta?.findings as { analysis?: VideoAnalysis } | undefined)?.analysis ?? null, findings,
    };
  }
  return ctx;
}
