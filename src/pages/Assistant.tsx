import { useEffect, useRef, useState } from 'react';
import { Bot, Plus, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/shared/PageHeader';
import { ConnectYouTubeCard } from '@/components/shared/ConnectYouTubeCard';
import { RichText } from '@/components/shared/RichText';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useChannels } from '@/hooks/useChannels';
import { useAsk, useConversations, useDeleteConversation, useMessages } from '@/hooks/useAssistant';

const STARTERS = ['Which video is performing best?', 'Why did my views change?', 'Where do my viewers come from?', 'What should I improve next?', 'When should I upload?', 'What keyword opportunities do I have?'];

export default function Assistant() {
  const { data: channels, isLoading } = useChannels();
  const channel = channels?.[0];
  const convs = useConversations(channel?.id);
  const del = useDeleteConversation();
  const ask = useAsk(channel?.id);
  const [convId, setConvId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const messages = useMessages(convId);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => end.current?.scrollIntoView({ behavior: 'smooth' }), [messages.data, pending]);

  const send = (text: string) => {
    const message = text.trim(); if (!message || ask.isPending) return;
    setPending(message); setDraft('');
    ask.mutate({ message, conversationId: convId }, {
      onSuccess: (r) => { setConvId(r.conversation_id); setPending(null); },
      onError: (e) => { setPending(null); setDraft(message); toast.error(e.message); },
    });
  };
  const last = [...(messages.data ?? [])].reverse().find((m) => m.role === 'assistant');
  const followUps = (last?.data_refs as { followUps?: string[] } | null)?.followUps ?? [];

  return (
    <AppLayout>
      <div className="space-y-4 max-w-5xl">
        <PageHeader title="Assistant" description="Ask questions about your channel. Answers come from your stored data, with no AI model." />
        {isLoading && <Skeleton className="h-64 w-full" />}
        {!isLoading && !channel && <ConnectYouTubeCard />}
        {channel && (
          <div className="grid gap-4 md:grid-cols-[220px_1fr]">
            <aside className="space-y-2">
              <Button variant="outline" size="sm" className="w-full gap-2" onClick={() => { setConvId(null); setPending(null); }}><Plus className="h-4 w-4" />New chat</Button>
              <ul className="space-y-1">
                {(convs.data ?? []).map((c) => (
                  <li key={c.id} className="flex items-center gap-1">
                    <button onClick={() => setConvId(c.id)} className={`flex-1 text-left text-sm truncate px-2 py-1.5 hover:bg-muted/50 ${c.id === convId ? 'text-primary bg-muted/50' : 'text-foreground'}`} title={c.title ?? ''}>{c.title ?? 'Chat'}</button>
                    <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Delete conversation" onClick={() => del.mutate(c.id, { onSuccess: () => c.id === convId && setConvId(null) })}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </li>
                ))}
              </ul>
            </aside>

            <section className="border border-border bg-card flex flex-col min-h-[28rem]">
              <div className="flex-1 p-4 space-y-4 overflow-y-auto max-h-[60vh]" aria-live="polite">
                {!convId && !pending && (
                  <div className="text-center space-y-3 py-8">
                    <Bot className="h-8 w-8 mx-auto text-muted-foreground" />
                    <p className="text-sm text-muted-foreground max-w-md mx-auto">I can explain your numbers, find your best videos, summarise recommendations and more. I only use data stored in your account and I will say when something is missing.</p>
                    <div className="flex flex-wrap gap-2 justify-center">{STARTERS.map((s) => <Button key={s} size="sm" variant="outline" onClick={() => send(s)}>{s}</Button>)}</div>
                  </div>
                )}
                {messages.isLoading && convId && <Skeleton className="h-16 w-2/3" />}
                {(messages.data ?? []).map((m) => (
                  <div key={m.id} className={m.role === 'user' ? 'flex justify-end' : ''}>
                    <div className={`max-w-[85%] p-3 ${m.role === 'user' ? 'bg-primary/15 text-foreground' : 'bg-muted/40 text-foreground'}`}>
                      {m.role === 'user' ? <p className="text-sm">{m.content}</p> : <RichText text={m.content} />}
                      {m.role === 'assistant' && ((m.data_refs as { sources?: string[] } | null)?.sources?.length ?? 0) > 0 && <p className="text-[11px] text-muted-foreground mt-2">Sources: {(m.data_refs as { sources: string[] }).sources.join('; ')}</p>}
                    </div>
                  </div>
                ))}
                {pending && <><div className="flex justify-end"><div className="max-w-[85%] p-3 bg-primary/15 text-sm">{pending}</div></div><div className="p-3 bg-muted/40 w-24"><Skeleton className="h-4 w-full" /></div></>}
                <div ref={end} />
              </div>
              {followUps.length > 0 && !pending && <div className="px-4 pb-2 flex flex-wrap gap-2">{followUps.slice(0, 3).map((f) => <Button key={f} size="sm" variant="ghost" className="text-xs h-auto py-1 whitespace-normal text-left" onClick={() => send(f)}>{f}</Button>)}</div>}
              <form className="border-t border-border p-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
                <Input aria-label="Ask a question" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={500} placeholder="Ask about your channel…" disabled={ask.isPending} />
                <Button type="submit" size="icon" disabled={ask.isPending || !draft.trim()} aria-label="Send"><Send className="h-4 w-4" /></Button>
              </form>
            </section>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
