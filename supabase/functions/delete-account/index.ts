// Authenticated. Revokes Google access for every connected channel, then permanently deletes the account and all its data.
import { handler, HttpError, json, requireEnv } from '../_shared/http.ts';
import { adminClient, requireUser } from '../_shared/supabase.ts';
import { decryptSecret } from '../_shared/crypto.ts';
import { revokeToken } from '../_shared/google.ts';

Deno.serve(handler(async (req) => {
  const user = await requireUser(req);
  const { confirm } = await req.json().catch(() => ({})) as { confirm?: unknown };
  if (confirm !== 'DELETE') throw new HttpError(400, 'Type DELETE to confirm');

  const admin = adminClient();
  const { data: tokens } = await admin.from('youtube_oauth_tokens').select('refresh_token_enc').eq('user_id', user.id);
  let revoked = 0;
  for (const t of tokens ?? []) {
    try { if (await revokeToken(await decryptSecret(t.refresh_token_enc, requireEnv('TOKEN_ENCRYPTION_KEY')))) revoked++; } catch { /* best effort */ }
  }
  // Every table references auth.users with ON DELETE CASCADE, so this removes all of the user's data.
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) throw new HttpError(500, 'Could not delete the account');
  return json({ deleted: true, tokensRevoked: revoked, channelsWithTokens: tokens?.length ?? 0 });
}));
