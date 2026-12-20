import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { invoke } from '@/hooks/useYouTube';

export interface AskReply { conversation_id: string; reply: { text: string; followUps: string[]; sources: string[]; grounded: boolean } }

export function useConversations(channelId: string | undefined) {
  return useQuery({
    queryKey: ['assistant', 'conversations', channelId], enabled: Boolean(channelId),
    queryFn: async () => {
      const { data, error } = await supabase.from('assistant_conversations').select('id, title, created_at').eq('channel_id', channelId!).order('created_at', { ascending: false }).limit(30);
      if (error) throw error;
      return data;
    },
  });
}

export function useMessages(conversationId: string | null) {
  return useQuery({
    queryKey: ['assistant', 'messages', conversationId], enabled: Boolean(conversationId),
    queryFn: async () => {
      const { data, error } = await supabase.from('assistant_messages').select('id, role, content, data_refs, created_at').eq('conversation_id', conversationId!).order('created_at');
      if (error) throw error;
      return data;
    },
  });
}

export function useAsk(channelId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ message, conversationId }: { message: string; conversationId: string | null }) =>
      invoke<AskReply>('assistant-chat', { channel_id: channelId, message, conversation_id: conversationId ?? undefined }),
    onSuccess: (r) => { void qc.invalidateQueries({ queryKey: ['assistant', 'messages', r.conversation_id] }); void qc.invalidateQueries({ queryKey: ['assistant', 'conversations'] }); },
  });
}

export function useDeleteConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => { const { error } = await supabase.from('assistant_conversations').delete().eq('id', id); if (error) throw error; },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['assistant'] }),
  });
}
