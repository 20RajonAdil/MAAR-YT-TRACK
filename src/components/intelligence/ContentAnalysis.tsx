import { useEffect, useState } from 'react';
import { CheckCircle2, CircleAlert, MinusCircle, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { FindingCard } from './shared';
import { useAnalyzeVideo, useVideoIntel } from '@/hooks/useIntelligence';
import { formatDateTime } from '@/lib/format';
import type { VideoAnalysis } from '@/lib/intelligence-types';

const ICON = { pass: <CheckCircle2 className="h-4 w-4 text-primary shrink-0" />, warn: <CircleAlert className="h-4 w-4 text-muted-foreground shrink-0" />, fail: <XCircle className="h-4 w-4 text-destructive shrink-0" />, skipped: <MinusCircle className="h-4 w-4 text-muted-foreground shrink-0" /> };

export function ContentAnalysis({ videoId, videoTitle, initialNotes }: { videoId: string; videoTitle: string; initialNotes: string | null }) {
  const intel = useVideoIntel(videoId);
  const analyze = useAnalyzeVideo(videoId);
  const [notes, setNotes] = useState(initialNotes ?? '');
  const [fresh, setFresh] = useState<VideoAnalysis | null>(null);
  useEffect(() => setNotes(initialNotes ?? ''), [initialNotes]);

  const a = fresh ?? intel.data?.analysis ?? null;
  const run = () => analyze.mutate(notes.trim() || null, { onSuccess: (r) => { setFresh(r.analysis); toast.success('Analysis updated'); }, onError: (e) => toast.error(e.message) });

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle className="text-base">Content analysis</CardTitle>
          <CardDescription>Reads the title, description, tags and anything you tell us about the video. Rule-based and explained: no AI model involved.</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="creator-notes">What does this video actually contain? (optional)</Label>
            <Textarea id="creator-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} rows={3}
              placeholder="e.g. microphone placement, acoustic panels, budget gear list. Helps when the YouTube description is thin." />
            <Button size="sm" onClick={run} disabled={analyze.isPending}>{analyze.isPending ? 'Analysing…' : a ? 'Re-analyse' : 'Analyse this video'}</Button>
          </div>

          {!a && !intel.isLoading && <p className="text-sm text-muted-foreground">No analysis yet. Run it above, or use Update insights on the Recommendations page to analyse every video.</p>}
          {a && (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-3xl font-semibold text-foreground">{a.score}<span className="text-base text-muted-foreground">/100</span></p>
                <div className="text-sm text-muted-foreground">
                  <p>Metadata quality score</p>
                  {intel.data?.analyzedAt && <p className="text-xs">Last stored {formatDateTime(intel.data.analyzedAt)}</p>}
                </div>
                <Badge variant="outline">{a.intent.label}</Badge>
              </div>

              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-1">What the video appears to be about</p>
                <div className="flex flex-wrap gap-2">{a.topics.map((t) => <Badge key={t.phrase} variant="secondary">{t.phrase}</Badge>)}</div>
                {a.relevance.titleCoverageInDescription !== null && <p className="text-xs text-muted-foreground mt-2">{Math.round(a.relevance.titleCoverageInDescription * 100)}% of the title's subject words appear in the description.</p>}
              </div>

              <ul className="space-y-2">
                {a.checks.map((c) => (
                  <li key={c.id} className="flex gap-2 text-sm">{ICON[c.status]}<span><span className="font-medium text-foreground">{c.label}.</span> <span className="text-muted-foreground">{c.detail}</span></span></li>
                ))}
              </ul>

              {a.suggestions.length > 0 && (
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-1">Suggestions</p>
                  <ul className="list-disc pl-5 space-y-1 text-sm text-foreground">{a.suggestions.map((s) => <li key={s}>{s}</li>)}</ul>
                  <p className="text-xs text-muted-foreground mt-2">Only add what is true of the video. Avoid repeating phrases or promising what the video does not deliver.</p>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
      {(intel.data?.findings ?? []).map((f) => <FindingCard key={f.code} f={f} videoTitle={videoTitle} />)}
    </div>
  );
}
