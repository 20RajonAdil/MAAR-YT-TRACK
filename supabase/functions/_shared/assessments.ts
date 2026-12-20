import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type { VideoAnalysis } from './intelligence/video-analysis.ts';

export const severityOf = (score: number) => (score < 35 ? 'medium' : score < 55 ? 'low' : 'info');

export async function storeMetadataAssessment(admin: SupabaseClient, userId: string, channelId: string, videoId: string, a: VideoAnalysis, lastScore?: number | null, lastAt?: string | null) {
  const recent = lastAt && Date.now() - Date.parse(lastAt) < 20 * 3600_000;
  if (recent && lastScore === a.score) return false;      // unchanged and fresh: do not add a duplicate history row
  await admin.from('video_assessments').insert({ user_id: userId, channel_id: channelId, video_id: videoId, assessment_type: 'metadata', score: a.score, severity: severityOf(a.score), findings: { analysis: a } });
  return true;
}
