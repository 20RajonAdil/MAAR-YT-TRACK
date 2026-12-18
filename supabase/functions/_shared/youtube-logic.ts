// Pure helpers for turning YouTube API responses into database rows. No network, no Deno globals.

/** Videos at or under this length are labelled "short". See docs/SETUP.md for the limitation. */
export const SHORTS_MAX_SECONDS = 60;

/** Parse an ISO-8601 duration such as PT1H2M3S / P0D. Returns null if unparseable. */
export function parseIsoDuration(iso: string | undefined | null): number | null {
  if (!iso) return null;
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso);
  if (!m) return null;
  const [, d, h, min, s] = m;
  return Number(d ?? 0) * 86400 + Number(h ?? 0) * 3600 + Number(min ?? 0) * 60 + Number(s ?? 0);
}

export type VideoType = 'short' | 'long' | 'live' | 'unknown';

/**
 * The official API has no "is a Short" field, so this is a documented heuristic:
 * livestreams are 'live'; <= 60s is 'short'; otherwise 'long'. Unknown duration => 'unknown'.
 */
export function classifyVideo(durationSeconds: number | null, hasLiveDetails: boolean): VideoType {
  if (hasLiveDetails) return 'live';
  if (durationSeconds === null) return 'unknown';
  return durationSeconds <= SHORTS_MAX_SECONDS ? 'short' : 'long';
}

/** YouTube returns counters as strings and omits them when hidden. */
export function toCount(v: string | number | undefined | null): number | null {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

interface Thumbs { [k: string]: { url?: string } | undefined }
export function bestThumbnail(t: Thumbs | undefined): string | null {
  if (!t) return null;
  return t.maxres?.url ?? t.standard?.url ?? t.high?.url ?? t.medium?.url ?? t.default?.url ?? null;
}

export interface YtVideoItem {
  id: string;
  snippet?: {
    title?: string; description?: string; tags?: string[]; publishedAt?: string;
    categoryId?: string; defaultLanguage?: string; defaultAudioLanguage?: string; thumbnails?: Thumbs;
  };
  contentDetails?: { duration?: string };
  statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
  status?: { privacyStatus?: string };
  liveStreamingDetails?: unknown;
}

export function mapVideoItem(item: YtVideoItem, channelId: string, userId: string, nowIso: string) {
  const duration = parseIsoDuration(item.contentDetails?.duration);
  return {
    channel_id: channelId,
    user_id: userId,
    yt_video_id: item.id,
    title: item.snippet?.title ?? '(untitled)',
    description: item.snippet?.description ?? null,
    tags: item.snippet?.tags ?? null,
    published_at: item.snippet?.publishedAt ?? null,
    duration_seconds: duration,
    video_type: classifyVideo(duration, Boolean(item.liveStreamingDetails)),
    thumbnail_url: bestThumbnail(item.snippet?.thumbnails),
    category_id: item.snippet?.categoryId ?? null,
    default_language: item.snippet?.defaultLanguage ?? item.snippet?.defaultAudioLanguage ?? null,
    privacy_status: item.status?.privacyStatus ?? null,
    view_count: toCount(item.statistics?.viewCount),
    like_count: toCount(item.statistics?.likeCount),
    comment_count: toCount(item.statistics?.commentCount),
    stats_fetched_at: nowIso,
  };
}

export function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}
