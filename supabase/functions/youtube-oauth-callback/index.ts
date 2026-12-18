// Public endpoint (verify_jwt = false): Google redirects the browser here after consent.
// Identity comes from the HMAC-signed `state`, never from request parameters.
import { requireEnv } from '../_shared/http.ts';
import { adminClient } from '../_shared/supabase.ts';
import { encryptSecret, verifyState } from '../_shared/crypto.ts';
import { exchangeCode, SCOPE_YT_ANALYTICS, SCOPE_YT_READONLY } from '../_shared/google.ts';
import { fetchMyChannels } from '../_shared/youtube-api.ts';
import { channelColumns } from '../_shared/sync.ts';

function back(reason: 'connected' | string): Response {
  const app = requireEnv('APP_URL').replace(/\/$/, '');
  const q = reason === 'connected' ? 'youtube=connected' : `youtube=error&reason=${encodeURIComponent(reason)}`;
  return new Response(null, { status: 302, headers: { Location: `${app}/settings?${q}` } });
}

Deno.serve(async (req) => {
  try {
    const url = new URL(req.url);
    if (url.searchParams.get('error')) return back('access_denied');

    const code = url.searchParams.get('code');
    const state = await verifyState(url.searchParams.get('state') ?? '', requireEnv('OAUTH_STATE_SECRET'));
    if (!code || !state) return back('invalid_state');

    const token = await exchangeCode(code);
    const scopes = token.scope.split(' ');
    // Google lets users untick individual permissions, so check what was actually granted.
    if (!scopes.includes(SCOPE_YT_READONLY)) return back('missing_youtube_permission');
    if (!token.refresh_token) return back('no_refresh_token');

    const channels = await fetchMyChannels(token.access_token);
    if (channels.length === 0) return back('no_channel');

    const admin = adminClient();
    const key = requireEnv('TOKEN_ENCRYPTION_KEY');
    const analytics = scopes.includes(SCOPE_YT_ANALYTICS);

    for (const ch of channels) {
      const { data: row, error } = await admin.from('youtube_channels').upsert({
        user_id: state.uid,
        yt_channel_id: ch.id,
        ...channelColumns(ch),
        granted_scopes: scopes,
        analytics_authorized: analytics,
        connection_status: 'active',
      }, { onConflict: 'user_id,yt_channel_id' }).select('id').single();
      if (error || !row) return back('storage_failed');

      const { error: tokenError } = await admin.from('youtube_oauth_tokens').upsert({
        channel_id: row.id,
        user_id: state.uid,
        refresh_token_enc: await encryptSecret(token.refresh_token, key),
        access_token_enc: await encryptSecret(token.access_token, key),
        access_token_expires_at: new Date(Date.now() + token.expires_in * 1000).toISOString(),
        scopes,
      }, { onConflict: 'channel_id' });
      if (tokenError) return back('storage_failed');
    }
    return back('connected');
  } catch (e) {
    console.error('oauth callback failed:', e instanceof Error ? e.message : 'unknown');
    return back('unexpected');
  }
});
