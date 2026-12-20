import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/shared/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import { ConnectYouTubeCard } from '@/components/shared/ConnectYouTubeCard';
import { ConfidenceBadge } from '@/components/intelligence/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useChannels } from '@/hooks/useChannels';
import { useKeywordHistory, useRunKeywordResearch } from '@/hooks/useIntelligence';
import { formatCount, formatDateTime } from '@/lib/format';
import type { KeywordCandidate, Provenance } from '@/lib/intelligence-types';
import type { KeywordResearchRow } from '@/integrations/supabase/types';

const bar = (label: string, v: number, hint: string) => (
  <div key={label} title={hint}><div className="flex justify-between text-xs text-muted-foreground"><span>{label}</span><span>{Math.round(v * 100)}</span></div><div className="h-1 bg-muted"><div className="h-full bg-primary" style={{ width: `${v * 100}%` }} /></div></div>
);

function Candidate({ c, previous }: { c: KeywordCandidate; previous?: number }) {
  const [open, setOpen] = useState(false);
  const e = c.evidence;
  return (
    <li className="border border-border p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Badge className="text-sm">{c.score}</Badge><span className="font-medium text-foreground">{c.phrase}</span><ConfidenceBadge c={c.confidence} />
        {previous !== undefined && c.score !== previous && <span className="text-xs text-muted-foreground">{c.score > previous ? '▲' : '▼'} {Math.abs(c.score - previous)} since last time</span>}
        <button className="ml-auto text-xs underline text-muted-foreground hover:text-foreground" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'} the working</button>
      </div>
      {open && (
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-4">
            {bar('Relevance', c.components.relevance, 'How closely it matches your topic')}
            {bar('Demand signal', c.components.demand, 'Estimated from how fast matching videos gain views. Not search volume.')}
            {bar('Competition', c.components.competition, 'Higher = harder. Estimated from title saturation, competitor channel size and market size.')}
            {bar('Channel fit', c.components.fit, 'How similar videos have done on your own channel. 50 = no history.')}
          </div>
          <ul className="text-xs text-muted-foreground space-y-1">
            <li>Used by {e.videosUsing} of the {e.sampleSize} top results; in the title of {Math.round(e.titleShare * 100)}%.</li>
            <li>Matching videos gain about {formatCount(e.medianViewsPerDay)} views/day (typical); {Math.round(e.recentShare * 100)}% were published in the last 90 days.</li>
            {e.medianChannelSubs !== null && <li>Typical channel using it has about {formatCount(e.medianChannelSubs)} subscribers.</li>}
            <li>{e.ownVideosMatched >= 2 ? `${e.ownVideosMatched} of your videos use it (about ${e.ownViewsVsChannelMedian}× your usual views).` : 'No meaningful history of this phrase on your channel.'}</li>
            {e.examples.map((x) => <li key={x.title}>Example: “{x.title}” ({formatCount(x.views)} views)</li>)}
          </ul>
        </div>
      )}
    </li>
  );
}

export default function Keywords() {
  const { data: channels, isLoading } = useChannels();
  const channel = channels?.[0];
  const history = useKeywordHistory(channel?.id);
  const research = useRunKeywordResearch(channel?.id);
  const [seed, setSeed] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selected: KeywordResearchRow | undefined = useMemo(() => history.data?.find((h) => h.id === selectedId) ?? history.data?.[0], [history.data, selectedId]);
  const previous = useMemo(() => selected ? history.data?.find((h) => h.seed_norm === selected.seed_norm && h.created_at < selected.created_at) : undefined, [history.data, selected]);
  const prevScores = useMemo(() => new Map(((previous?.results as unknown as KeywordCandidate[]) ?? []).map((c) => [c.phrase, c.score])), [previous]);
  const results = (selected?.results as unknown as KeywordCandidate[]) ?? [];
  const prov = selected?.data_provenance as unknown as Provenance | undefined;

  const submit = () => research.mutate({ seed: seed.trim() }, {
    onSuccess: (r) => { setSelectedId(r.research.id); toast.success(r.cached ? 'Showing research from the last 24 hours (no quota used)' : 'Research complete'); },
    onError: (e) => toast.error(e.message),
  });

  return (
    <AppLayout>
      <div className="space-y-6 max-w-4xl">
        <PageHeader title="Keywords" description="Find relevant topics worth making videos about" />
        {isLoading && <Skeleton className="h-40 w-full" />}
        {!isLoading && !channel && <ConnectYouTubeCard />}
        {channel && (
          <>
            <Card><CardContent className="p-4 space-y-2">
              <Label htmlFor="seed">Topic or keyword</Label>
              <div className="flex gap-2 flex-wrap">
                <Input id="seed" className="max-w-md" value={seed} maxLength={80} placeholder="e.g. podcast studio setup" onChange={(e) => setSeed(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && seed.trim().length >= 2 && !research.isPending && submit()} />
                <Button onClick={submit} disabled={research.isPending || seed.trim().length < 2} className="gap-2"><Search className="h-4 w-4" />{research.isPending ? 'Researching…' : 'Research'}</Button>
              </div>
              <p className="text-xs text-muted-foreground">Each new search uses about 100 units of the YouTube API's daily quota, so it is limited per day. Repeating a search within 24 hours is free.</p>
            </CardContent></Card>

            {history.isLoading && <Skeleton className="h-40 w-full" />}
            {!history.isLoading && !selected && <EmptyState icon={Search} title="No research yet" description="Enter a topic above. Results come from the public top results for that phrase plus your own channel's history." />}
            {selected && (
              <Card>
                <CardHeader><CardTitle className="text-base">“{selected.seed}”</CardTitle><CardDescription>Researched {formatDateTime(selected.created_at)}{previous ? ` · compared with ${formatDateTime(previous.created_at)}` : ''}</CardDescription></CardHeader>
                <CardContent className="space-y-3">
                  {prov?.note && <p className="text-sm text-muted-foreground">{prov.note}</p>}
                  <ul className="space-y-2">{results.map((c) => <Candidate key={c.phrase} c={c} previous={prevScores.get(c.phrase)} />)}</ul>
                  {prov && (
                    <div className="text-xs text-muted-foreground border-t border-border pt-3 space-y-1">
                      <p><strong>Straight from YouTube:</strong> {prov.api.join(', ')}.</p>
                      <p><strong>Estimated by this app:</strong> {prov.estimate.join(', ')}.</p>
                      <p><strong>Not available:</strong> {prov.notAvailable.join(', ')}.</p>
                      {prov.sampleSize !== undefined && <p>Based on {prov.sampleSize} public results{prov.totalResultsApprox ? `; YouTube reports roughly ${formatCount(prov.totalResultsApprox)} matching videos (approximate)` : ''}. Opportunity score = 35% relevance + 25% demand + 25% low competition + 15% channel fit.</p>}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
            {(history.data?.length ?? 0) > 0 && (
              <Card><CardHeader><CardTitle className="text-base">Research history</CardTitle></CardHeader><CardContent>
                <ul className="divide-y divide-border">{history.data!.map((h) => {
                  const top = (h.results as unknown as KeywordCandidate[])[0];
                  return <li key={h.id}><button onClick={() => setSelectedId(h.id)} className={`w-full text-left py-2 flex justify-between gap-3 text-sm hover:text-primary ${h.id === selected?.id ? 'text-primary' : 'text-foreground'}`}><span className="truncate">{h.seed}</span><span className="text-muted-foreground shrink-0">{top ? `top ${top.score}` : 'no results'} · {formatDateTime(h.created_at)}</span></button></li>;
                })}</ul>
              </CardContent></Card>
            )}
          </>
        )}
      </div>
    </AppLayout>
  );
}
