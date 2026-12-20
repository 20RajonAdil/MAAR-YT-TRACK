// Authenticated. Researches a seed phrase from public YouTube results (about 102 quota units) and scores the opportunities.
import { handler, HttpError, json } from '../_shared/http.ts';
import { adminClient, requireUser } from '../_shared/supabase.ts';
import { getAccessToken } from '../_shared/tokens.ts';
import { AuthExpiredError, fetchChannelSubscribers, fetchVideoDetails, QuotaExceededError, searchVideos } from '../_shared/youtube-api.ts';
import { toCount } from '../_shared/youtube-logic.ts';
import { normalize } from '../_shared/intelligence/text.ts';
import { scoreKeywords, WEIGHTS, type SampleVideo } from '../_shared/intelligence/keywords.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(handler(async (req) => {
  const user = await requireUser(req);
  const { channel_id, seed, video_id } = await req.json().catch(() => ({})) as { channel_id?: unknown; seed?: unknown; video_id?: unknown };
  if (typeof channel_id !== 'string' || !UUID.test(channel_id)) throw new HttpError(400, 'channel_id is required');
  if (typeof seed !== 'string' || seed.trim().length < 2 || seed.trim().length > 80) throw new HttpError(400, 'Enter a keyword or topic of 2 to 80 characters');
  if (video_id != null && (typeof video_id !== 'string' || !UUID.test(video_id))) throw new HttpError(400, 'video_id is invalid');

  const admin = adminClient();
  const { data: channel } = await admin.from('youtube_channels').select('id, connection_status, subscriber_count, hidden_subscriber_count').eq('id', channel_id).eq('user_id', user.id).maybeSingle();
  if (!channel) throw new HttpError(404, 'Channel not found');
  if (channel.connection_status !== 'active') throw new HttpError(409, 'This channel needs to be reconnected');

  const cleanSeed = seed.trim().replace(/\s+/g, ' ');
  const seedNorm = normalize(cleanSeed);
  if (!seedNorm) throw new HttpError(400, 'Enter a keyword made of words');

  // Cache: the same seed researched in the last 24h is returned as-is (no quota spent).
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { data: cached } = await admin.from('keyword_research').select('*').eq('user_id', user.id).eq('seed_norm', seedNorm).gte('created_at', since).order('created_at', { ascending: false }).limit(1);
  if (cached?.[0]) return json({ cached: true, research: cached[0] });

  const limit = Number(Deno.env.get('KEYWORD_DAILY_LIMIT') ?? 5);
  const dayStart = new Date(); dayStart.setUTCHours(0, 0, 0, 0);
  const { count } = await admin.from('keyword_research').select('id', { count: 'exact', head: true }).eq('user_id', user.id).gte('created_at', dayStart.toISOString());
  if ((count ?? 0) >= limit) throw new HttpError(429, `Daily keyword research limit reached (${limit}). Each search uses a large share of the YouTube API quota. Try again tomorrow or open a previous result from your history.`);

  try {
    const token = await getAccessToken(admin, channel_id);
    const { hits, totalResults } = await searchVideos(token, cleanSeed);
    const details = hits.length ? await fetchVideoDetails(token, hits.map((h) => h.videoId)) : [];
    const subs = hits.length ? await fetchChannelSubscribers(token, [...new Set(hits.map((h) => h.channelId))]) : {};
    const chanOf = new Map(hits.map((h) => [h.videoId, h.channelId]));
    const sample: SampleVideo[] = details.filter((d) => d.snippet?.publishedAt && chanOf.has(d.id)).map((d) => ({
      videoId: d.id, channelId: chanOf.get(d.id)!, title: d.snippet?.title ?? '', tags: d.snippet?.tags ?? [], publishedAt: d.snippet!.publishedAt!, views: toCount(d.statistics?.viewCount) ?? 0,
    }));
    const { data: own } = await admin.from('videos').select('title, tags, view_count').eq('channel_id', channel_id).limit(1000);

    const result = scoreKeywords({
      seed: cleanSeed, totalResultsApprox: totalResults, sample, channelSubs: subs, now: new Date(),
      creatorSubs: channel.hidden_subscriber_count ? null : channel.subscriber_count,
      ownVideos: (own ?? []).map((o) => ({ title: o.title, tags: o.tags ?? [], views: o.view_count ?? 0 })),
    });
    const { data: row, error } = await admin.from('keyword_research').insert({
      user_id: user.id, channel_id, video_id: video_id ?? null, seed: cleanSeed, seed_norm: seedNorm, results: result.candidates,
      data_provenance: { ...result.provenance, sampleSize: result.sampleSize, totalResultsApprox: result.totalResultsApprox, note: result.note, weights: WEIGHTS, quotaUnitsUsed: 102 },
    }).select('*').single();
    if (error) throw new HttpError(500, 'Failed to store research');
    return json({ cached: false, research: row });
  } catch (e) {
    if (e instanceof QuotaExceededError) throw new HttpError(429, 'YouTube API quota reached for today. Try again tomorrow.');
    if (e instanceof AuthExpiredError) throw new HttpError(409, 'Google rejected the stored access. Please reconnect.');
    throw e;
  }
}));
