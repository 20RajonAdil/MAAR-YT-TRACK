import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

export function useNotifications(limit = 20) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['notifications', user?.id, limit], enabled: Boolean(user), refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('notifications').select('id, type, severity, title, body, data, read_at, created_at').order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      return data;
    },
  });
}

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[] | 'all') => {
      let q = supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
      if (ids !== 'all') q = q.in('id', ids);
      const { error } = await q; if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
}
