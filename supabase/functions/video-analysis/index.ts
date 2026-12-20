// Authenticated. Analyses one video's title/description (plus optional creator notes). No external calls, no quota.
import { handler, HttpError, json } from '../_shared/http.ts';
import { adminClient, requireUser } from '../_shared/supabase.ts';
import { analyzeVideo } from '../_shared/intelligence/video-analysis.ts';
import { storeMetadataAssessment } from '../_shared/assessments.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(handler(async (req) => {
  const user = await requireUser(req);
  const { video_id, creator_notes } = await req.json().catch(() => ({})) as { video_id?: unknown; creator_notes?: unknown };
  if (typeof video_id !== 'string' || !UUID.test(video_id)) throw new HttpError(400, 'video_id is required');
  if (creator_notes != null && (typeof creator_notes !== 'string' || creator_notes.length > 2000)) throw new HttpError(400, 'Notes must be text of at most 2000 characters');

  const admin = adminClient();
  const { data: v } = await admin.from('videos').select('id, channel_id, title, description, tags, creator_notes').eq('id', video_id).eq('user_id', user.id).maybeSingle();
  if (!v) throw new HttpError(404, 'Video not found');

  let notes: string | null = v.creator_notes;
  if (typeof creator_notes === 'string') {
    notes = creator_notes.trim() || null;
    if (notes !== v.creator_notes) await admin.from('videos').update({ creator_notes: notes }).eq('id', v.id).eq('user_id', user.id);
  }
  const analysis = analyzeVideo({ title: v.title, description: v.description, tags: v.tags, creatorNotes: notes });
  const { data: last } = await admin.from('video_assessments').select('score, created_at').eq('video_id', v.id).eq('assessment_type', 'metadata').order('created_at', { ascending: false }).limit(1);
  await storeMetadataAssessment(admin, user.id, v.channel_id, v.id, analysis, last?.[0]?.score, last?.[0]?.created_at);
  return json({ analysis, creator_notes: notes });
}));
