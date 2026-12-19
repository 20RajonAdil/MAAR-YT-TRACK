import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/** Pull the server's friendly error message out of a failed Edge Function call. */
async function functionError(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response } | null)?.context;
  if (ctx && typeof ctx.json === 'function') {
    try {
      const body = await ctx.json();
      if (body?.error) return String(body.error);
    } catch { /* fall through */ }
  }
  return error instanceof Error ? error.message : 'Request failed';
}

export async function invoke<T>(name: string, body?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>(name, { body });
  if (error) throw new Error(await functionError(error));
  return data as T;
}

export function useConnectYouTube() {
  return useMutation({
    mutationFn: async () => {
      const { url } = await invoke<{ url: string }>('youtube-connect-start');
      window.location.assign(url); // leave the app for Google's consent screen
    },
  });
}

export interface SyncResponse { throttled: boolean; videos: number; truncated: boolean; syncedAt: string | null }

export function useSyncChannel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (channelId: string) => invoke<SyncResponse>('youtube-sync', { channel_id: channelId }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['channels'] });
      void qc.invalidateQueries({ queryKey: ['videos'] });
      void qc.invalidateQueries({ queryKey: ['stats-history'] });
    },
  });
}

export function useDisconnectChannel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (channelId: string) => invoke<{ deleted: boolean; revoked_at_google: boolean }>('youtube-disconnect', { channel_id: channelId }),
    onSuccess: () => void qc.invalidateQueries(),
  });
}
