import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lightbulb } from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/shared/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import { ConnectYouTubeCard } from '@/components/shared/ConnectYouTubeCard';
import { ConfidenceBadge, RunInsightsButton } from '@/components/intelligence/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useChannels } from '@/hooks/useChannels';
import { useChannelInsight, useRecommendations, useUpdateRecStatus } from '@/hooks/useIntelligence';
import type { HealthPayload, Outcome } from '@/lib/intelligence-types';
import type { RecommendationRow } from '@/integrations/supabase/types';

const TABS: { id: RecommendationRow['status']; label: string }[] = [
  { id: 'open', label: 'To do' }, { id: 'accepted', label: 'In progress' }, { id: 'done', label: 'Done' }, { id: 'dismissed', label: 'Dismissed' },
];
const KIND: Record<string, string> = {
  fix_metadata: 'Title & description', investigate_decline: 'Investigate decline', follow_up: 'Follow-up idea', investigate_channel: 'Channel trend',
  resume_cadence: 'Upload rhythm', investigate_traffic: 'Traffic shift', publish_window: 'Publish timing', keyword_opportunity: 'Keyword',
};
const VERDICT: Record<Outcome['verdict'], string> = { improved: 'Improved afterwards', no_clear_change: 'No clear change afterwards', declined: 'Declined afterwards', not_measurable: 'Could not be measured' };

function Evidence({ evidence }: { evidence: Record<string, unknown> }) {
  const rows = Object.entries(evidence).filter(([, v]) => v !== null && typeof v !== 'object' || Array.isArray(v));
  return <div className="text-xs text-muted-foreground space-y-1 border-t border-border pt-2">{rows.map(([k, v]) => <p key={k}>{k}: {Array.isArray(v) ? v.join(' · ') : String(v)}</p>)}</div>;
}

export default function Recommendations() {
  const { data: channels, isLoading } = useChannels();
  const channel = channels?.[0];
  const recs = useRecommendations(channel?.id);
  const health = useChannelInsight<HealthPayload>(channel?.id, 'health');
  const update = useUpdateRecStatus();
  const [tab, setTab] = useState<RecommendationRow['status']>('open');
  const [openId, setOpenId] = useState<string | null>(null);

  const shown = useMemo(() => (recs.data ?? []).filter((r) => r.status === tab), [recs.data, tab]);
  const record = useMemo(() => {
    const m: Record<string, { n: number; improved: number }> = {};
    for (const r of recs.data ?? []) { const o = r.outcome as unknown as Outcome | null; if (!o || o.verdict === 'not_measurable') continue; const e = (m[r.kind] ??= { n: 0, improved: 0 }); e.n++; if (o.verdict === 'improved') e.improved++; }
    return m;
  }, [recs.data]);
  const act = (id: string, status: RecommendationRow['status']) => update.mutate({ id, status }, { onError: (e) => toast.error(e.message) });

  return (
    <AppLayout>
      <div className="space-y-6 max-w-4xl">
        <PageHeader title="Recommendations" description="What to improve next, ranked by impact, confidence and effort">
          {channel && <RunInsightsButton channelId={channel.id} computedAt={health.data?.computedAt} />}
        </PageHeader>
        {isLoading && <Skeleton className="h-40 w-full" />}
        {!isLoading && !channel && <ConnectYouTubeCard />}
        {channel && (
          <>
            <p className="text-xs text-muted-foreground">Priority = impact × confidence ÷ effort, computed from your own data by transparent rules. It is a suggestion, not a prediction. Once you mark a recommendation done, the app measures what happened to that video afterwards and learns which kinds of advice have worked for you.</p>
            <div className="flex gap-1 flex-wrap" role="group" aria-label="Status filter">
              {TABS.map((t) => <Button key={t.id} size="sm" variant={tab === t.id ? 'default' : 'outline'} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>{t.label} ({(recs.data ?? []).filter((r) => r.status === t.id).length})</Button>)}
            </div>
            {recs.isLoading && <Skeleton className="h-40 w-full" />}
            {!recs.isLoading && (recs.data ?? []).length === 0 && <EmptyState icon={Lightbulb} title="No recommendations yet" description="Press Update insights to analyse your videos, upload history and analytics." />}
            {shown.length === 0 && (recs.data ?? []).length > 0 && <p className="text-sm text-muted-foreground">Nothing here.</p>}
            {shown.map((r) => {
              const o = r.outcome as unknown as Outcome | null;
              return (
                <Card key={r.id}><CardContent className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{r.priority_score ?? '–'}</Badge><Badge variant="outline">{KIND[r.kind] ?? r.kind}</Badge>
                    {r.confidence !== null && <ConfidenceBadge c={r.confidence} />}{r.effort && <Badge variant="outline">{r.effort} effort</Badge>}
                  </div>
                  <p className="font-medium text-foreground">{r.title}</p>
                  <p className="text-sm text-muted-foreground">{r.rationale}</p>
                  {r.video_id && <Link to={`/videos/${r.video_id}`} className="text-sm text-primary hover:underline">Open the video</Link>}
                  {o && (
                    <p className="text-sm border border-border p-2"><strong>{VERDICT[o.verdict]}.</strong> {o.beforeViews != null && o.afterViews != null ? `About ${o.beforeViews} views in the 14 days before, ${o.afterViews} in the 14 days after. ` : ''}{o.note}</p>
                  )}
                  <button className="text-xs underline text-muted-foreground hover:text-foreground" aria-expanded={openId === r.id} onClick={() => setOpenId(openId === r.id ? null : r.id)}>{openId === r.id ? 'Hide' : 'Show'} the evidence</button>
                  {openId === r.id && <Evidence evidence={r.evidence as Record<string, unknown>} />}
                  <div className="flex gap-2 flex-wrap">
                    {r.status === 'open' && <><Button size="sm" onClick={() => act(r.id, 'accepted')}>Start</Button><Button size="sm" variant="outline" onClick={() => act(r.id, 'done')}>Mark done</Button><Button size="sm" variant="ghost" onClick={() => act(r.id, 'dismissed')}>Dismiss</Button></>}
                    {r.status === 'accepted' && <Button size="sm" onClick={() => act(r.id, 'done')}>Mark done</Button>}
                    {(r.status === 'done' || r.status === 'dismissed') && <Button size="sm" variant="outline" onClick={() => act(r.id, 'open')}>Reopen</Button>}
                  </div>
                </CardContent></Card>
              );
            })}
            {Object.keys(record).length > 0 && (
              <Card><CardContent className="p-4 space-y-1">
                <p className="font-medium text-foreground">Track record on your channel</p>
                {Object.entries(record).map(([k, v]) => <p key={k} className="text-sm text-muted-foreground">{KIND[k] ?? k}: improved {v.improved} of {v.n} measured{v.n < 5 ? ' (too few to adjust ranking yet)' : ''}</p>)}
              </CardContent></Card>
            )}
          </>
        )}
      </div>
    </AppLayout>
  );
}
