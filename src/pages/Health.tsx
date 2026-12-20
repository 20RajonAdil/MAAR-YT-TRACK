import { HeartPulse, Info } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/shared/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import { ConnectYouTubeCard } from '@/components/shared/ConnectYouTubeCard';
import { FindingCard, RunInsightsButton } from '@/components/intelligence/shared';
import { Skeleton } from '@/components/ui/skeleton';
import { supabase } from '@/integrations/supabase/client';
import { useChannels, useVideos } from '@/hooks/useChannels';
import { useChannelInsight } from '@/hooks/useIntelligence';
import type { Finding, HealthPayload } from '@/lib/intelligence-types';

const ORDER = { high: 0, medium: 1, low: 2, info: 3 } as const;

export default function Health() {
  const { data: channels, isLoading } = useChannels();
  const channel = channels?.[0];
  const health = useChannelInsight<HealthPayload>(channel?.id, 'health');
  const { data: videos } = useVideos(channel?.id);
  const perf = useQuery({
    queryKey: ['intel', 'perf', channel?.id], enabled: Boolean(channel),
    queryFn: async () => {
      const { data, error } = await supabase.from('video_assessments').select('findings, created_at').eq('channel_id', channel!.id).eq('assessment_type', 'performance').order('created_at', { ascending: false }).limit(200);
      if (error) throw error;
      const seen = new Set<string>();
      return data.map((d) => d.findings as unknown as Finding).filter((f) => { const k = `${f.videoId}:${f.code}`; if (seen.has(k)) return false; seen.add(k); return true; });
    },
  });
  const titles = new Map((videos ?? []).map((v) => [v.id, v.title]));
  const all = [...(health.data?.payload.findings ?? []), ...(perf.data ?? [])].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  const p = health.data?.payload;

  return (
    <AppLayout>
      <div className="space-y-6 max-w-4xl">
        <PageHeader title="Video Health" description="Statistically unusual changes, explained with the data behind them">
          {channel && <RunInsightsButton channelId={channel.id} computedAt={health.data?.computedAt} />}
        </PageHeader>
        {isLoading && <Skeleton className="h-40 w-full" />}
        {!isLoading && !channel && <ConnectYouTubeCard />}
        {channel && !health.isLoading && !p && <EmptyState icon={HeartPulse} title="No health check yet" description="Press Update insights. It compares recent performance with your own history and with similar videos." />}
        {p && (
          <>
            <p className="text-xs text-muted-foreground flex gap-2"><Info className="h-4 w-4 shrink-0" />Normal ups and downs are ignored: a change is only flagged when it is large relative to your usual variation and enough history exists. Observations are facts from your data; possible causes are hypotheses.</p>
            {all.length === 0 && <EmptyState icon={HeartPulse} title="Nothing unusual detected" description={`${p.videosAnalyzed} videos checked. Performance looks within your normal range.`} />}
            {all.map((f, i) => <FindingCard key={`${f.code}-${f.videoId ?? i}`} f={f} videoTitle={f.videoId ? titles.get(f.videoId) : undefined} />)}
            {p.weakMetadataVideos > 0 && <p className="text-sm text-muted-foreground">{p.weakMetadataVideos} video(s) have weak titles or descriptions. See the content analysis on each video, or the Recommendations page for the ones worth fixing first.</p>}
            {p.skipped.length > 0 && (
              <div className="border border-border p-3 space-y-1"><p className="text-sm font-medium text-foreground">Checks that could not run yet</p>{p.skipped.map((s) => <p key={s} className="text-sm text-muted-foreground">{s}</p>)}</div>
            )}
          </>
        )}
      </div>
    </AppLayout>
  );
}
