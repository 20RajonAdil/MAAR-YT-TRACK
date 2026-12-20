import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { invoke } from '@/hooks/useYouTube';
import type { Finding, VideoAnalysis } from '@/lib/intelligence-types';
import type { KeywordResearchRow, RecommendationRow } from '@/integrations/supabase/types';

export function useRunIntelligence(channelId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => invoke<{ videosAnalyzed: number; findings: number; recommendations: number; outcomesEvaluated: number; skipped: string[] }>('intelligence-run', { channel_id: channelId }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['intel'] }),
  });
}

export function useChannelInsight<T>(channelId: string | undefined, kind: string) {
  return useQuery({
    queryKey: ['intel', 'insight', channelId, kind], enabled: Boolean(channelId),
    queryFn: async () => {
      const { data, error } = await supabase.from('channel_insights').select('payload, computed_at').eq('channel_id', channelId!).eq('kind', kind).maybeSingle();
      if (error) throw error;
      return data ? { payload: data.payload as T, computedAt: data.computed_at } : null;
    },
  });
}

export function useRecommendations(channelId: string | undefined) {
  return useQuery({
    queryKey: ['intel', 'recs', channelId], enabled: Boolean(channelId),
    queryFn: async (): Promise<RecommendationRow[]> => {
      const { data, error } = await supabase.from('recommendations').select('*').eq('channel_id', channelId!).order('priority_score', { ascending: false, nullsFirst: false }).limit(300);
      if (error) throw error;
      return data;
    },
  });
}

export function useUpdateRecStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: RecommendationRow['status'] }) => {
      const { error } = await supabase.from('recommendations').update({ status }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['intel', 'recs'] }),
  });
}

export function useKeywordHistory(channelId: string | undefined) {
  return useQuery({
    queryKey: ['intel', 'keywords', channelId], enabled: Boolean(channelId),
    queryFn: async (): Promise<KeywordResearchRow[]> => {
      const { data, error } = await supabase.from('keyword_research').select('*').eq('channel_id', channelId!).order('created_at', { ascending: false }).limit(50);
      if (error) throw error;
      return data;
    },
  });
}

export function useRunKeywordResearch(channelId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ seed, videoId }: { seed: string; videoId?: string }) => invoke<{ cached: boolean; research: KeywordResearchRow }>('keyword-research', { channel_id: channelId, seed, video_id: videoId }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['intel', 'keywords'] }),
  });
}

export function useVideoIntel(videoId: string | undefined) {
  return useQuery({
    queryKey: ['intel', 'video', videoId], enabled: Boolean(videoId),
    queryFn: async () => {
      const { data, error } = await supabase.from('video_assessments').select('assessment_type, findings, created_at').eq('video_id', videoId!).order('created_at', { ascending: false }).limit(40);
      if (error) throw error;
      const meta = data.find((d) => d.assessment_type === 'metadata');
      const seen = new Set<string>();
      const findings = data.filter((d) => d.assessment_type === 'performance').map((d) => d.findings as unknown as Finding).filter((f) => !seen.has(f.code) && seen.add(f.code));
      return { analysis: (meta?.findings as { analysis?: VideoAnalysis } | undefined)?.analysis ?? null, analyzedAt: meta?.created_at ?? null, findings };
    },
  });
}

export function useAnalyzeVideo(videoId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (creatorNotes: string | null) => invoke<{ analysis: VideoAnalysis; creator_notes: string | null }>('video-analysis', { video_id: videoId, creator_notes: creatorNotes }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['intel', 'video', videoId] }); void qc.invalidateQueries({ queryKey: ['video', videoId] }); },
  });
}
