// Authenticated. Recomputes metadata scores, upload windows, health findings and recommendations from stored data.
import { handler, HttpError, json } from '../_shared/http.ts';
import { adminClient, requireUser } from '../_shared/supabase.ts';
import { runIntelligence } from '../_shared/intelligence-run.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(handler(async (req) => {
  const user = await requireUser(req);
  const { channel_id } = await req.json().catch(() => ({})) as { channel_id?: unknown };
  if (typeof channel_id !== 'string' || !UUID.test(channel_id)) throw new HttpError(400, 'channel_id is required');
  return json(await runIntelligence(adminClient(), channel_id, user.id));
}));
