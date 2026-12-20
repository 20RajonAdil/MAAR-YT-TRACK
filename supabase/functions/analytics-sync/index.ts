// Authenticated. Fetches (or serves from cache) YouTube Analytics reports for a channel or one video.
import { handler, HttpError, json } from '../_shared/http.ts';
import { adminClient, requireUser } from '../_shared/supabase.ts';
import { syncAnalytics } from '../_shared/analytics-sync.ts';
import { WINDOW_OPTIONS, type WindowDays } from '../_shared/analytics-logic.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(handler(async (req) => {
  const user = await requireUser(req);
  const body = await req.json().catch(() => ({}));
  const { channel_id, video_id } = body as { channel_id?: unknown; video_id?: unknown };
  const days = Number((body as { days?: unknown }).days ?? 28);

  if (typeof channel_id !== 'string' || !UUID.test(channel_id)) throw new HttpError(400, 'channel_id is required');
  if (video_id !== undefined && video_id !== null && (typeof video_id !== 'string' || !UUID.test(video_id))) throw new HttpError(400, 'video_id is invalid');
  if (!WINDOW_OPTIONS.includes(days as WindowDays)) throw new HttpError(400, 'days must be 7, 28 or 90');

  return json(await syncAnalytics(adminClient(), channel_id, user.id, days as WindowDays, (video_id as string | undefined) ?? null));
}));
