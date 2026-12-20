import { HttpError } from './http.ts';
import { chunk, type YtVideoItem } from './youtube-logic.ts';

const BASE = 'https://www.googleapis.com/youtube/v3';

export class QuotaExceededError extends Error {}
export class AuthExpiredError extends Error {}

async function ytGet<T>(path: string, params: Record<string, string>, accessToken: string): Promise<T> {
  const res = await fetch(`${BASE}/${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
  });
  if (res.ok) return await res.json();
  const body = await res.json().catch(() => ({}));
  const reason: string | undefined = body?.error?.errors?.[0]?.reason;
  if (res.status === 401) throw new AuthExpiredError('access token rejected');
  if (res.status === 403 && (reason === 'quotaExceeded' || reason === 'rateLimitExceeded')) throw new QuotaExceededError('YouTube API quota exceeded');
  throw new HttpError(502, `YouTube API error (${res.status}${reason ? `: ${reason}` : ''})`);
}

export interface YtChannel {
  id: string;
  snippet?: { title?: string; description?: string; customUrl?: string; country?: string; thumbnails?: Record<string, { url?: string }> };
  statistics?: { subscriberCount?: string; viewCount?: string; videoCount?: string; hiddenSubscriberCount?: boolean };
  contentDetails?: { relatedPlaylists?: { uploads?: string } };
}

/** 1 quota unit. Returns the channel(s) owned by the authorised Google account. */
export async function fetchMyChannels(accessToken: string): Promise<YtChannel[]> {
  const data = await ytGet<{ items?: YtChannel[] }>('channels', { part: 'snippet,statistics,contentDetails', mine: 'true', maxResults: '50' }, accessToken);
  return data.items ?? [];
}

export async function fetchChannelById(accessToken: string, ytChannelId: string): Promise<YtChannel | null> {
  const data = await ytGet<{ items?: YtChannel[] }>('channels', { part: 'snippet,statistics,contentDetails', id: ytChannelId }, accessToken);
  return data.items?.[0] ?? null;
}

/** 1 quota unit per page of 50. maxPages bounds quota use per sync. */
export async function listUploadVideoIds(accessToken: string, uploadsPlaylistId: string, maxPages: number): Promise<{ ids: string[]; truncated: boolean }> {
  const ids: string[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const params: Record<string, string> = { part: 'contentDetails', playlistId: uploadsPlaylistId, maxResults: '50' };
    if (pageToken) params.pageToken = pageToken;
    const data = await ytGet<{ items?: { contentDetails?: { videoId?: string } }[]; nextPageToken?: string }>('playlistItems', params, accessToken);
    for (const it of data.items ?? []) if (it.contentDetails?.videoId) ids.push(it.contentDetails.videoId);
    pageToken = data.nextPageToken;
    if (!pageToken) return { ids, truncated: false };
  }
  return { ids, truncated: true };
}

/** 1 quota unit per 50 videos. */
export async function fetchVideoDetails(accessToken: string, ids: string[]): Promise<YtVideoItem[]> {
  const out: YtVideoItem[] = [];
  for (const group of chunk(ids, 50)) {
    const data = await ytGet<{ items?: YtVideoItem[] }>('videos', {
      part: 'snippet,contentDetails,statistics,status,liveStreamingDetails', id: group.join(','), maxResults: '50',
    }, accessToken);
    out.push(...(data.items ?? []));
  }
  return out;
}

export interface SearchHit { videoId: string; channelId: string; title: string }

/** search.list costs 100 quota units per call. Returns up to 50 hits and YouTube's approximate total (capped, not exact). */
export async function searchVideos(accessToken: string, q: string): Promise<{ hits: SearchHit[]; totalResults: number | null }> {
  const data = await ytGet<{ items?: { id?: { videoId?: string }; snippet?: { channelId?: string; title?: string } }[]; pageInfo?: { totalResults?: number } }>(
    'search', { part: 'snippet', type: 'video', q, maxResults: '50', order: 'relevance' }, accessToken);
  const hits = (data.items ?? []).flatMap((i) => (i.id?.videoId && i.snippet?.channelId ? [{ videoId: i.id.videoId, channelId: i.snippet.channelId, title: i.snippet.title ?? '' }] : []));
  return { hits, totalResults: data.pageInfo?.totalResults ?? null };
}

/** 1 quota unit per 50 channels. Subscriber counts are null when the channel hides them. */
export async function fetchChannelSubscribers(accessToken: string, ids: string[]): Promise<Record<string, number | null>> {
  const out: Record<string, number | null> = {};
  for (const group of chunk(ids, 50)) {
    const data = await ytGet<{ items?: { id: string; statistics?: { subscriberCount?: string; hiddenSubscriberCount?: boolean } }[] }>(
      'channels', { part: 'statistics', id: group.join(','), maxResults: '50' }, accessToken);
    for (const c of data.items ?? []) out[c.id] = c.statistics?.hiddenSubscriberCount ? null : Number(c.statistics?.subscriberCount ?? NaN) || null;
  }
  return out;
}
