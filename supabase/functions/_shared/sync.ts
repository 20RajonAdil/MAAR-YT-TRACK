import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { HttpError } from './http.ts';
import { getAccessToken } from './tokens.ts';
import { AuthExpiredError, fetchChannelById, fetchVideoDetails, listUploadVideoIds, QuotaExceededError, type YtChannel } from './youtube-api.ts';
import { bestThumbnail, chunk, mapVideoItem, toCount } from './youtube-logic.ts';

export const MIN_SYNC_INTERVAL_MS = 10 * 60 * 1000;   // protects API quota
export const MAX_UPLOAD_PAGES = 20;                    // 20 pages x 50 = up to 1,000 videos per sync

export function channelColumns(ch: YtChannel) {
  return {
    title: ch.snippet?.title ?? 'Untitled channel',
    description: ch.snippet?.description ?? null,
    custom_url: ch.snippet?.customUrl ?? null,
    thumbnail_url: bestThumbnail(ch.snippet?.thumbnails),
    country: ch.snippet?.country ?? null,
    uploads_playlist_id: ch.contentDetails?.relatedPlaylists?.uploads ?? null,
    subscriber_count: toCount(ch.statistics?.subscriberCount),
    hidden_subscriber_count: Boolean(ch.statistics?.hiddenSubscriberCount),
    view_count: toCount(ch.statistics?.viewCount),
    video_count: toCount(ch.statistics?.videoCount),
  };
}

export interface SyncResult { throttled: boolean; videos: number; truncated: boolean; syncedAt: string | null }

/** Pull channel stats + uploads for one channel the caller owns, and record today's stats snapshot. */
export async function syncChannel(admin: SupabaseClient, channelId: string, userId: string, force: boolean): Promise<SyncResult> {
  const { data: channel } = await admin.from('youtube_channels').select('*').eq('id', channelId).eq('user_id', userId).maybeSingle();
  if (!channel) throw new HttpError(404, 'Channel not found');
  if (channel.connection_status !== 'active') throw new HttpError(409, 'This channel needs to be reconnected');

  const last = channel.last_synced_at ? new Date(channel.last_synced_at).getTime() : 0;
  if (!force && Date.now() - last < MIN_SYNC_INTERVAL_MS) {
    return { throttled: true, videos: 0, truncated: false, syncedAt: channel.last_synced_at };
  }

  const accessToken = await getAccessToken(admin, channelId);
  try {
    const fresh = await fetchChannelById(accessToken, channel.yt_channel_id);
    if (!fresh) throw new HttpError(404, 'Channel no longer available on YouTube');
    const cols = channelColumns(fresh);
    const uploads = cols.uploads_playlist_id ?? channel.uploads_playlist_id;
    if (!uploads) throw new HttpError(502, 'Channel has no uploads playlist');

    const { ids, truncated } = await listUploadVideoIds(accessToken, uploads, MAX_UPLOAD_PAGES);
    const items = await fetchVideoDetails(accessToken, ids);
    const nowIso = new Date().toISOString();
    const rows = items.map((it) => mapVideoItem(it, channelId, userId, nowIso));

    // creator_notes is deliberately absent from these rows, so upserts never overwrite it.
    const stored: { id: string; view_count: number | null; like_count: number | null; comment_count: number | null }[] = [];
    for (const group of chunk(rows, 200)) {
      const { data, error } = await admin.from('videos').upsert(group, { onConflict: 'channel_id,yt_video_id' }).select('id, view_count, like_count, comment_count');
      if (error) throw new HttpError(500, 'Failed to store videos');
      stored.push(...(data ?? []));
    }
    // One counter snapshot per video per day: powers trend detection without spending Analytics API quota.
    const today = nowIso.slice(0, 10);
    for (const group of chunk(stored, 200)) {
      await admin.from('video_stats_snapshots').upsert(group.map((v) => ({
        video_id: v.id, channel_id: channelId, user_id: userId, snapshot_date: today, view_count: v.view_count, like_count: v.like_count, comment_count: v.comment_count,
      })), { onConflict: 'video_id,snapshot_date' });
    }

    await admin.from('channel_stats_snapshots').upsert({
      channel_id: channelId, user_id: userId, snapshot_date: nowIso.slice(0, 10),
      subscribers: cols.hidden_subscriber_count ? null : cols.subscriber_count, views: cols.view_count, videos: cols.video_count,
    }, { onConflict: 'channel_id,snapshot_date' });

    await admin.from('youtube_channels').update({ ...cols, last_synced_at: nowIso }).eq('id', channelId);
    return { throttled: false, videos: rows.length, truncated, syncedAt: nowIso };
  } catch (e) {
    if (e instanceof QuotaExceededError) throw new HttpError(429, 'YouTube API quota reached for today. Try again tomorrow.');
    if (e instanceof AuthExpiredError) throw new HttpError(409, 'Google rejected the stored access. Please reconnect.');
    throw e;
  }
}
