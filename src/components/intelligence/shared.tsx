import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Cpu, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useRunIntelligence } from '@/hooks/useIntelligence';
import { formatDateTime } from '@/lib/format';
import type { Confidence, Finding, Severity } from '@/lib/intelligence-types';

const SEV: Record<Severity, { label: string; cls: string }> = {
  high: { label: 'High', cls: 'border-destructive text-destructive' }, medium: { label: 'Medium', cls: 'border-destructive/60 text-destructive' },
  low: { label: 'Low', cls: 'border-border text-muted-foreground' }, info: { label: 'Opportunity', cls: 'border-primary text-primary' },
};
export const SeverityBadge = ({ s }: { s: Severity }) => <Badge variant="outline" className={SEV[s].cls}>{SEV[s].label}</Badge>;
export const ConfidenceBadge = ({ c }: { c: Confidence | number }) => {
  const label = typeof c === 'number' ? (c >= 0.7 ? 'high' : c >= 0.45 ? 'medium' : 'low') : c;
  return <Badge variant="outline" title="How much data and consistency stand behind this">{label} confidence{typeof c === 'number' ? ` (${Math.round(c * 100)}%)` : ''}</Badge>;
};

export function RunInsightsButton({ channelId, computedAt }: { channelId: string; computedAt?: string | null }) {
  const run = useRunIntelligence(channelId);
  return (
    <div className="flex items-center gap-3 flex-wrap">
      {computedAt && <span className="text-xs text-muted-foreground">Last updated {formatDateTime(computedAt)}</span>}
      <Button size="sm" className="gap-2" disabled={run.isPending}
        onClick={() => run.mutate(undefined, { onSuccess: (r) => toast.success(`Updated: ${r.videosAnalyzed} videos analysed, ${r.recommendations} recommendations`), onError: (e) => toast.error(e.message) })}>
        {run.isPending ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Cpu className="h-4 w-4" />}{run.isPending ? 'Analysing…' : 'Update insights'}
      </Button>
    </div>
  );
}

function List({ title, items, muted }: { title: string; items: string[]; muted?: boolean }) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-1">{title}</p>
      <ul className={`list-disc pl-5 space-y-1 text-sm ${muted ? 'text-muted-foreground' : 'text-foreground'}`}>{items.map((i) => <li key={i}>{i}</li>)}</ul>
    </div>
  );
}

export function FindingCard({ f, videoTitle }: { f: Finding; videoTitle?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Card><CardContent className="p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <SeverityBadge s={f.severity} /><ConfidenceBadge c={f.confidence} />
        <p className="font-medium text-foreground">{f.title}</p>
      </div>
      {videoTitle && f.videoId && <Link to={`/videos/${f.videoId}`} className="text-sm text-primary hover:underline block truncate">{videoTitle}</Link>}
      <List title="What we observed" items={f.observed} />
      <List title="Possible causes (hypotheses, not confirmed)" items={f.possibleCauses} muted />
      <List title="What you could investigate" items={f.investigate} />
      <button className="text-xs text-muted-foreground hover:text-foreground underline" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide' : 'Show'} the data behind this</button>
      {open && (
        <div className="text-xs text-muted-foreground space-y-1 border-t border-border pt-2">
          <p>Method: {f.significance.method}{f.significance.z !== null ? ` (z = ${f.significance.z})` : ''}</p>
          {Object.entries(f.metrics).map(([k, v]) => <p key={k}>{k}: {String(v)}</p>)}
        </div>
      )}
    </CardContent></Card>
  );
}
