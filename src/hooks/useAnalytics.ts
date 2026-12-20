import { useEffect, useMemo, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { invoke } from '@/hooks/useYouTube';
import { addDays, fillDays, parseDailySnapshot, type SourceRow, type WindowDays } from '@/lib/analytics';

/**
 * Asks the server to fetch analytics for this scope once per (channel, video, window).
 * The server caches (6h TTL, permanent once data has settled), so repeat visits cost no API quota.
 */
export function useEnsureAnalytics(channelId: string | undefined, videoId: string | null, days: WindowDays, enabled: boolean) {
  const qc = useQueryClient();
  const requested = useRef<string | null>(null);
  const mutation = useMutation({
    mutationFn: () => invoke<{ fetchedReports: number; cachedReports: number }>('analytics-sync', { channel_id: channelId, video_id: videoId, days }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['analytics', channelId] }),
  });
  const { mutate } = mutation;

  useEffect(() => {
    if (!enabled || !channelId) return;
    const key = `${channelId}|${videoId ?? ''}|${days}`;
    if (requested.current === key) return;
    requested.current = key;
    mutate();
  }, [enabled, channelId, videoId, days, mutate]);

  return mutation;
}

export function useDailySeries(channelId: string | undefined, videoId: string | null) {
  const query = useQuery({
    queryKey: ['analytics', channelId, videoId, 'day'],
    enabled: Boolean(channelId),
    queryFn: async () => {
      let q = supabase.from('analytics_snapshots').select('metrics, period_start, period_end, fetched_at')
        .eq('channel_id', channelId!).eq('dimension', 'day').order('fetched_at', { ascending: false }).limit(1);
      q = videoId ? q.eq('video_id', videoId) : q.is('video_id', null);
      const { data, error } = await q;
      if (error) throw error;
      return data[0] ?? null;
    },
  });
  const rows = useMemo(() => {
    const snap = query.data;
    return snap ? fillDays(parseDailySnapshot(snap.metrics), snap.period_start, snap.period_end) : [];
  }, [query.data]);
  return { ...query, rows, end: query.data?.period_end ?? null, fetchedAt: query.data?.fetched_at ?? null };
}

export interface TrafficData { current: SourceRow[]; previous: SourceRow[]; fetchedAt: string | null }

export function useTraffic(channelId: string | undefined, videoId: string | null, days: WindowDays) {
  return useQuery({
    queryKey: ['analytics', channelId, videoId, 'traffic', days],
    enabled: Boolean(channelId),
    queryFn: async (): Promise<TrafficData> => {
      let q = supabase.from('traffic_source_reports').select('source_type, views, watch_time_minutes, period_start, period_end, fetched_at')
        .eq('channel_id', channelId!).eq('window_days', days).order('period_end', { ascending: false }).limit(400);
      q = videoId ? q.eq('video_id', videoId) : q.is('video_id', null);
      const { data, error } = await q;
      if (error) throw error;
      if (data.length === 0) return { current: [], previous: [], fetchedAt: null };
      const latestEnd = data[0].period_end;
      const cur = data.filter((r) => r.period_end === latestEnd);
      const prevEnd = addDays(cur[0].period_start, -1);
      const toRows = (rs: typeof data): SourceRow[] => rs.map((r) => ({ source: r.source_type, views: Number(r.views), minutes: Number(r.watch_time_minutes ?? 0) }));
      return { current: toRows(cur), previous: toRows(data.filter((r) => r.period_end === prevEnd)), fetchedAt: cur[0].fetched_at };
    },
  });
}

export interface BreakdownRow { key: string; views: number; minutes: number; subs?: number }

/** Channel-level breakdowns stored as one snapshot per dimension: country, deviceType, video. */
export function useBreakdown(channelId: string | undefined, dimension: 'country' | 'deviceType' | 'video', days: WindowDays) {
  return useQuery({
    queryKey: ['analytics', channelId, null, dimension, days],
    enabled: Boolean(channelId),
    queryFn: async (): Promise<BreakdownRow[]> => {
      const { data, error } = await supabase.from('analytics_snapshots').select('metrics')
        .eq('channel_id', channelId!).eq('dimension', dimension).eq('window_days', days).is('video_id', null)
        .order('period_end', { ascending: false }).order('fetched_at', { ascending: false }).limit(1);
      if (error) throw error;
      const rows = (data[0]?.metrics as { rows?: Record<string, unknown>[] } | undefined)?.rows ?? [];
      return rows.map((r) => ({
        key: String(r[dimension]), views: Number(r.views ?? 0), minutes: Number(r.estimatedMinutesWatched ?? 0), subs: r.subscribersGained === undefined ? undefined : Number(r.subscribersGained),
      }));
    },
  });
}
