// Authenticated. Returns the Google consent URL for the signed-in user to open.
import { handler, json, requireEnv } from '../_shared/http.ts';
import { requireUser } from '../_shared/supabase.ts';
import { signState } from '../_shared/crypto.ts';
import { buildAuthUrl } from '../_shared/google.ts';

Deno.serve(handler(async (req) => {
  const user = await requireUser(req);
  const state = await signState(
    { uid: user.id, exp: Date.now() + 10 * 60 * 1000, nonce: crypto.randomUUID() },
    requireEnv('OAUTH_STATE_SECRET'),
  );
  return json({ url: buildAuthUrl(state) });
}));
