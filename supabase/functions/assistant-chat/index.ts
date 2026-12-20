// Authenticated. Answers a question from stored data using the rule-based assistant (no language model, no external calls).
import { handler, HttpError, json } from '../_shared/http.ts';
import { adminClient, requireUser } from '../_shared/supabase.ts';
import { answer, parseQuestion, resolveVideo } from '../_shared/intelligence/assistant.ts';
import { loadContext, loadVideoList } from '../_shared/assistant-context.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOURLY_LIMIT = 60;

Deno.serve(handler(async (req) => {
  const user = await requireUser(req);
  const { channel_id, message, conversation_id } = await req.json().catch(() => ({})) as { channel_id?: unknown; message?: unknown; conversation_id?: unknown };
  if (typeof channel_id !== 'string' || !UUID.test(channel_id)) throw new HttpError(400, 'channel_id is required');
  if (typeof message !== 'string' || message.trim().length === 0 || message.length > 500) throw new HttpError(400, 'Ask a question of up to 500 characters');
  if (conversation_id != null && (typeof conversation_id !== 'string' || !UUID.test(conversation_id))) throw new HttpError(400, 'conversation_id is invalid');

  const admin = adminClient();
  const { data: channel } = await admin.from('youtube_channels').select('id').eq('id', channel_id).eq('user_id', user.id).maybeSingle();
  if (!channel) throw new HttpError(404, 'Channel not found');

  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await admin.from('assistant_messages').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('role', 'user').gte('created_at', hourAgo);
  if ((count ?? 0) >= HOURLY_LIMIT) throw new HttpError(429, 'You have asked a lot of questions this hour. Please wait a little.');

  let convId = conversation_id as string | undefined;
  let lastVideoId: string | null = null;
  if (convId) {
    const { data: conv } = await admin.from('assistant_conversations').select('id').eq('id', convId).eq('user_id', user.id).maybeSingle();
    if (!conv) throw new HttpError(404, 'Conversation not found');
    const { data: last } = await admin.from('assistant_messages').select('data_refs').eq('conversation_id', convId).eq('role', 'assistant').order('created_at', { ascending: false }).limit(1);
    lastVideoId = (last?.[0]?.data_refs as { videoId?: string } | undefined)?.videoId ?? null;
  } else {
    const { data: created, error } = await admin.from('assistant_conversations').insert({ user_id: user.id, channel_id, title: message.trim().slice(0, 60) }).select('id').single();
    if (error || !created) throw new HttpError(500, 'Could not start the conversation');
    convId = created.id;
  }

  const text = message.trim();
  const parsed = parseQuestion(text);
  const rows = await loadVideoList(admin, channel_id);
  const ref = resolveVideo(text, rows.map((v) => ({ id: v.id, title: v.title, type: v.video_type, views: Number(v.view_count ?? 0), publishedAt: v.published_at })), lastVideoId);
  const ctx = await loadContext(admin, user.id, channel_id, parsed, ref, rows);
  const reply = answer(parsed, ctx, ref);

  await admin.from('assistant_messages').insert([
    { conversation_id: convId, user_id: user.id, role: 'user', content: text, intent: parsed.intent },
    { conversation_id: convId, user_id: user.id, role: 'assistant', content: reply.text, intent: parsed.intent, data_refs: { videoId: reply.videoId, sources: reply.sources, grounded: reply.grounded, followUps: reply.followUps } },
  ]);
  return json({ conversation_id: convId, reply: { text: reply.text, followUps: reply.followUps, sources: reply.sources, grounded: reply.grounded } });
}));
