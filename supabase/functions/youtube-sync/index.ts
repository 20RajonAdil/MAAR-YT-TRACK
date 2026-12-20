// Authenticated. Syncs one channel the caller owns. Throttled to protect API quota.
import { handler, HttpError, json } from '../_shared/http.ts';
import { adminClient, requireUser } from '../_shared/supabase.ts';
import { syncChannel } from '../_shared/sync.ts';

Deno.serve(handler(async (req) => {
  const user = await requireUser(req);
  const { channel_id } = await req.json().catch(() => ({}));
  if (typeof channel_id !== 'string') throw new HttpError(400, 'channel_id is required');
  return json(await syncChannel(adminClient(), channel_id, user.id, false));
}));
