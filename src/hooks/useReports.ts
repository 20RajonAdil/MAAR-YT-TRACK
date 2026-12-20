import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { invoke } from '@/hooks/useYouTube';

export interface Pair { current: number; previous: number; changePct: number | null }
interface Section { available: boolean; note?: string }
export interface WeeklyReport {
  periodStart: string; periodEnd: string; headline: string;
  summary: Section & { views?: Pair; watchHours?: Pair; netSubscribers?: Pair };
  subscribers: Section & { start?: number; end?: number; change?: number };
  uploads: Section & { videos?: { id: string; title: string; type: string; views: number }[] };
  topVideos: Section & { videos?: { id: string; title: string; gain: number }[] };
  traffic: Section & { sources?: { source: string; views: number; share: number; previousShare: number | null }[] };
  unusual: Section & { findings?: { title: string; severity: string; observed: string; videoId?: string }[] };
  keywords: Section & { items?: { phrase: string; score: number; seed: string }[] };
  recommendations: Section & { items?: { title: string; priority: number; rationale: string }[] };
}

export function useReports(channelId: string | undefined) {
  return useQuery({
    queryKey: ['reports', channelId], enabled: Boolean(channelId),
    queryFn: async () => {
      const { data, error } = await supabase.from('weekly_reports').select('id, period_start, period_end, content, created_at').eq('channel_id', channelId!).order('period_start', { ascending: false }).limit(52);
      if (error) throw error;
      return data.map((d) => ({ ...d, content: d.content as unknown as WeeklyReport }));
    },
  });
}

export function useGenerateReport(channelId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => invoke<{ periodStart: string; periodEnd: string }>('weekly-report', { channel_id: channelId }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['reports'] }); void qc.invalidateQueries({ queryKey: ['notifications'] }); },
  });
}
