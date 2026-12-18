import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

export function useChannels() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['channels', user?.id],
    enabled: Boolean(user),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('youtube_channels')
        .select('*')
        .order('created_at', { ascending: true });
      if (error) throw error;
      return data;
    },
  });
}

export function useVideos(channelId: string | undefined) {
  return useQuery({
    queryKey: ['videos', channelId],
    enabled: Boolean(channelId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('videos')
        .select('*')
        .eq('channel_id', channelId!)
        .order('published_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      return data;
    },
  });
}

export function useStatsHistory(channelId: string | undefined) {
  return useQuery({
    queryKey: ['stats-history', channelId],
    enabled: Boolean(channelId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('channel_stats_snapshots')
        .select('snapshot_date, subscribers, views, videos')
        .eq('channel_id', channelId!)
        .order('snapshot_date', { ascending: true })
        .limit(365);
      if (error) throw error;
      return data;
    },
  });
}
