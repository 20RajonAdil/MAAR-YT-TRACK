import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { decryptSecret, encryptSecret } from './crypto.ts';
import { HttpError, requireEnv } from './http.ts';
import { refreshAccessToken, TokenRevokedError } from './google.ts';
import { sendNotices } from './notify.ts';

/** Returns a valid access token for a channel, refreshing (and re-encrypting) it when near expiry. */
export async function getAccessToken(admin: SupabaseClient, channelId: string): Promise<string> {
  const key = requireEnv('TOKEN_ENCRYPTION_KEY');
  const { data: row, error } = await admin.from('youtube_oauth_tokens')
    .select('refresh_token_enc, access_token_enc, access_token_expires_at').eq('channel_id', channelId).maybeSingle();
  if (error || !row) throw new HttpError(404, 'No stored Google authorisation for this channel');

  const expires = row.access_token_expires_at ? new Date(row.access_token_expires_at).getTime() : 0;
  if (row.access_token_enc && expires - Date.now() > 60_000) return await decryptSecret(row.access_token_enc, key);

  try {
    const refreshed = await refreshAccessToken(await decryptSecret(row.refresh_token_enc, key));
    await admin.from('youtube_oauth_tokens').update({
      access_token_enc: await encryptSecret(refreshed.access_token, key),
      access_token_expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
    }).eq('channel_id', channelId);
    return refreshed.access_token;
  } catch (e) {
    if (e instanceof TokenRevokedError) {
      await admin.from('youtube_channels').update({ connection_status: 'revoked' }).eq('id', channelId);
      const { data: ch } = await admin.from('youtube_channels').select('user_id, title').eq('id', channelId).maybeSingle();
      if (ch) await sendNotices(admin, ch.user_id, channelId, [{ type: 'connection', severity: 'warning', title: 'Reconnect your YouTube channel', body: `Google access for ${ch.title} was revoked or expired, so syncing has stopped.`, dedupeKey: `revoked:${channelId}`, data: { href: '/settings' } }]);
      throw new HttpError(409, 'Google access was revoked. Please reconnect your channel.');
    }
    throw e;
  }
}
