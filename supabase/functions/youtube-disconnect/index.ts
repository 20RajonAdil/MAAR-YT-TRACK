// Authenticated. Revokes Google access, then deletes the channel and everything stored for it.
import { handler, HttpError, json, requireEnv } from '../_shared/http.ts';
import { adminClient, requireUser } from '../_shared/supabase.ts';
import { decryptSecret } from '../_shared/crypto.ts';
import { revokeToken } from '../_shared/google.ts';

Deno.serve(handler(async (req) => {
  const user = await requireUser(req);
  const { channel_id } = await req.json().catch(() => ({}));
  if (typeof channel_id !== 'string') throw new HttpError(400, 'channel_id is required');

  const admin = adminClient();
  const { data: channel } = await admin.from('youtube_channels').select('id').eq('id', channel_id).eq('user_id', user.id).maybeSingle();
  if (!channel) throw new HttpError(404, 'Channel not found');

  let revoked = false;
  const { data: tok } = await admin.from('youtube_oauth_tokens').select('refresh_token_enc').eq('channel_id', channel_id).maybeSingle();
  if (tok) {
    try { revoked = await revokeToken(await decryptSecret(tok.refresh_token_enc, requireEnv('TOKEN_ENCRYPTION_KEY'))); }
    catch { revoked = false; }
  }

  // ON DELETE CASCADE removes tokens, videos, snapshots, reports, assessments, recommendations...
  const { error } = await admin.from('youtube_channels').delete().eq('id', channel_id).eq('user_id', user.id);
  if (error) throw new HttpError(500, 'Failed to delete channel data');
  return json({ deleted: true, revoked_at_google: revoked });
}));
