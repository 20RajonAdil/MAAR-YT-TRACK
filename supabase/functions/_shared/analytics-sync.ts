import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { HttpError } from './http.ts';
import { getAccessToken } from './tokens.ts';
import { AuthExpiredError, QuotaExceededError } from './youtube-api.ts';
import { AnalyticsForbiddenError, queryReport } from './analytics-api.ts';
import {
  analyticsPeriods, BREAKDOWN_METRICS, DAILY_HISTORY_DAYS, DAILY_METRICS, needsRefresh, normalizeReport,
  type Periods, type WindowDays,
} from './analytics-logic.ts';

interface Ctx {
  admin: SupabaseClient; accessToken: string; channelId: string; userId: string;
  videoId: string | null; ytVideoId: string | null; now: Date; fetched: number; skipped: number;
}

const videoFilter = (c: Ctx): Record<string, string> => (c.ytVideoId ? { filters: `video==${c.ytVideoId}` } : {});

async function lastFetched(c: Ctx, table: 'analytics_snapshots' | 'traffic_source_reports', match: Record<string, string | number>): Promise<string | null> {
  let q = c.admin.from(table).select('fetched_at').eq('channel_id', c.channelId).order('fetched_at', { ascending: false }).limit(1);
  q = c.videoId ? q.eq('video_id', c.videoId) : q.is('video_id', null);
  for (const [k, v] of Object.entries(match)) q = q.eq(k, v);
  const { data } = await q;
  return data?.[0]?.fetched_at ?? null;
}

/** Store one dimension report as a single JSON snapshot row (idempotent via the cache-key constraint). */
async function snapshot(c: Ctx, dimension: string, start: string, end: string, windowDays: number, params: Record<string, string>) {
  const last = await lastFetched(c, 'analytics_snapshots', { dimension, period_start: start, period_end: end });
  if (!needsRefresh(last, end, c.now)) { c.skipped++; return; }
  const report = normalizeReport(await queryReport(c.accessToken, { startDate: start, endDate: end, ...videoFilter(c), ...params }));
  const { error } = await c.admin.from('analytics_snapshots').upsert({
    channel_id: c.channelId, user_id: c.userId, video_id: c.videoId, dimension,
    period_start: start, period_end: end, window_days: windowDays, metrics: report, fetched_at: c.now.toISOString(),
  }, { onConflict: 'channel_id,video_key,dimension,period_start,period_end' });
  if (error) throw new HttpError(500, 'Failed to store analytics');
  c.fetched++;
}

async function traffic(c: Ctx, start: string, end: string, windowDays: number) {
  const [withRows, markedEmpty] = await Promise.all([
    lastFetched(c, 'traffic_source_reports', { period_start: start, period_end: end }),
    lastFetched(c, 'analytics_snapshots', { dimension: 'traffic_empty', period_start: start, period_end: end }),
  ]);
  const last = [withRows, markedEmpty].filter((x): x is string => x !== null).sort().pop() ?? null;
  if (!needsRefresh(last, end, c.now)) { c.skipped++; return; }
  const report = normalizeReport(await queryReport(c.accessToken, {
    startDate: start, endDate: end, dimensions: 'insightTrafficSourceType', metrics: BREAKDOWN_METRICS, sort: '-views', ...videoFilter(c),
  }));
  // Replace the whole period so sources that vanished do not linger.
  let del = c.admin.from('traffic_source_reports').delete().eq('channel_id', c.channelId).eq('period_start', start).eq('period_end', end);
  del = c.videoId ? del.eq('video_id', c.videoId) : del.is('video_id', null);
  await del;
  if (report.rows.length > 0) {
    const { error } = await c.admin.from('traffic_source_reports').insert(report.rows.map((r) => ({
      channel_id: c.channelId, user_id: c.userId, video_id: c.videoId, period_start: start, period_end: end, window_days: windowDays,
      source_type: String(r.insightTrafficSourceType), views: Number(r.views ?? 0),
      watch_time_minutes: r.estimatedMinutesWatched === undefined ? null : Number(r.estimatedMinutesWatched),
      fetched_at: c.now.toISOString(),
    })));
    if (error) throw new HttpError(500, 'Failed to store traffic sources');
  } else {
    // Record "fetched, but empty" so we do not re-query on every visit.
    await c.admin.from('analytics_snapshots').upsert({
      channel_id: c.channelId, user_id: c.userId, video_id: c.videoId, dimension: 'traffic_empty',
      period_start: start, period_end: end, window_days: windowDays, metrics: { columns: [], rows: [] }, fetched_at: c.now.toISOString(),
    }, { onConflict: 'channel_id,video_key,dimension,period_start,period_end' });
  }
  c.fetched++;
}

export interface AnalyticsSyncResult { periods: Periods; fetchedReports: number; cachedReports: number }

export async function syncAnalytics(
  admin: SupabaseClient, channelId: string, userId: string, days: WindowDays, videoUuid: string | null,
): Promise<AnalyticsSyncResult> {
  const { data: channel } = await admin.from('youtube_channels').select('id, connection_status, analytics_authorized').eq('id', channelId).eq('user_id', userId).maybeSingle();
  if (!channel) throw new HttpError(404, 'Channel not found');
  if (channel.connection_status !== 'active') throw new HttpError(409, 'This channel needs to be reconnected');
  if (!channel.analytics_authorized) throw new HttpError(403, 'Analytics permission was not granted. Reconnect your channel and tick every permission.');

  let ytVideoId: string | null = null;
  if (videoUuid) {
    const { data: v } = await admin.from('videos').select('yt_video_id').eq('id', videoUuid).eq('channel_id', channelId).eq('user_id', userId).maybeSingle();
    if (!v) throw new HttpError(404, 'Video not found');
    ytVideoId = v.yt_video_id;
  }

  const now = new Date();
  const p = analyticsPeriods(days, now);
  const c: Ctx = { admin, accessToken: await getAccessToken(admin, channelId), channelId, userId, videoId: videoUuid, ytVideoId, now, fetched: 0, skipped: 0 };

  try {
    await snapshot(c, 'day', p.historyStart, p.end, DAILY_HISTORY_DAYS, { dimensions: 'day', metrics: DAILY_METRICS, sort: 'day' });
    await traffic(c, p.start, p.end, days);
    await traffic(c, p.prevStart, p.prevEnd, days);
    if (!videoUuid) {
      await snapshot(c, 'country', p.start, p.end, days, { dimensions: 'country', metrics: BREAKDOWN_METRICS, sort: '-views', maxResults: '25' });
      await snapshot(c, 'deviceType', p.start, p.end, days, { dimensions: 'deviceType', metrics: BREAKDOWN_METRICS, sort: '-views' });
      await snapshot(c, 'video', p.start, p.end, days, { dimensions: 'video', metrics: 'views,estimatedMinutesWatched,subscribersGained', sort: '-views', maxResults: '50' });
    }
  } catch (e) {
    if (e instanceof QuotaExceededError) throw new HttpError(429, 'YouTube Analytics quota reached. Try again later.');
    if (e instanceof AuthExpiredError) throw new HttpError(409, 'Google rejected the stored access. Please reconnect.');
    if (e instanceof AnalyticsForbiddenError) throw new HttpError(403, 'YouTube did not allow analytics access for this channel. Reconnect and grant every permission.');
    throw e;
  }
  return { periods: p, fetchedReports: c.fetched, cachedReports: c.skipped };
}
