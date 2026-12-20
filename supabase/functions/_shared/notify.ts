import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type { Notice } from './intelligence/notifications.ts';

/** Inserts notifications, silently skipping any whose dedupe key already exists for the user. */
export async function sendNotices(admin: SupabaseClient, userId: string, channelId: string | null, notices: Notice[]) {
  if (notices.length === 0) return;
  await admin.from('notifications').upsert(
    notices.map((n) => ({ user_id: userId, channel_id: channelId, type: n.type, severity: n.severity, title: n.title, body: n.body, data: n.data, dedupe_key: n.dedupeKey })),
    { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true },
  );
}
