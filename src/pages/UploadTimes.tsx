import { useState } from 'react';
import { Clock } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/shared/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import { ConnectYouTubeCard } from '@/components/shared/ConnectYouTubeCard';
import { ConfidenceBadge, RunInsightsButton } from '@/components/intelligence/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useChannels } from '@/hooks/useChannels';
import { useChannelInsight } from '@/hooks/useIntelligence';
import type { Stat, UploadTimeResult } from '@/lib/intelligence-types';

const tip = { background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))' };
const pct = (x: number) => Math.round(x * 100);

function StatBars({ title, stats }: { title: string; stats: Stat[] }) {
  return (
    <Card><CardHeader><CardTitle className="text-base">{title}</CardTitle><CardDescription>Typical rank of your uploads against nearby uploads (50% = average). Slots with few uploads are pulled toward 50%.</CardDescription></CardHeader>
      <CardContent><ul className="space-y-2">
        {stats.map((s) => (
          <li key={s.key} className="text-sm">
            <div className="flex justify-between"><span className="text-foreground">{s.label}</span><span className="text-muted-foreground">{pct(s.shrunk)}% · {s.n} upload{s.n === 1 ? '' : 's'}</span></div>
            <div className="h-1.5 bg-muted mt-1"><div className="h-full bg-primary" style={{ width: `${pct(s.shrunk)}%` }} /></div>
          </li>
        ))}
      </ul></CardContent></Card>
  );
}

export default function UploadTimes() {
  const { data: channels, isLoading } = useChannels();
  const channel = channels?.[0];
  const [type, setType] = useState<'long' | 'short'>('long');
  const long = useChannelInsight<UploadTimeResult>(channel?.id, 'upload_time:long');
  const short = useChannelInsight<UploadTimeResult>(channel?.id, 'upload_time:short');
  const cur = type === 'long' ? long : short;
  const r = cur.data?.payload;

  return (
    <AppLayout>
      <div className="space-y-6 max-w-4xl">
        <PageHeader title="Upload Times" description="When your past uploads performed best">
          {channel && <RunInsightsButton channelId={channel.id} computedAt={cur.data?.computedAt} />}
        </PageHeader>
        {isLoading && <Skeleton className="h-40 w-full" />}
        {!isLoading && !channel && <ConnectYouTubeCard />}
        {channel && (
          <>
            <div className="flex gap-1" role="group" aria-label="Format">
              <Button size="sm" variant={type === 'long' ? 'default' : 'outline'} aria-pressed={type === 'long'} onClick={() => setType('long')}>Long-form</Button>
              <Button size="sm" variant={type === 'short' ? 'default' : 'outline'} aria-pressed={type === 'short'} onClick={() => setType('short')}>Shorts</Button>
            </div>
            {!cur.isLoading && !r && <EmptyState icon={Clock} title="Not analysed yet" description="Press Update insights to study your publishing history." />}
            {r && r.confidence === 'insufficient' && <EmptyState icon={Clock} title="Not enough history yet" description={r.message} />}
            {r && r.confidence !== 'insufficient' && (
              <>
                <Card><CardContent className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center gap-2"><p className="font-medium text-foreground">{r.message}</p><ConfidenceBadge c={r.confidence} /></div>
                  {r.windows.map((w, i) => (
                    <div key={w.label} className="border border-border p-3">
                      <div className="flex flex-wrap items-center gap-2"><span className="text-sm text-muted-foreground">#{i + 1}</span><span className="font-medium text-foreground">{w.label}</span><ConfidenceBadge c={w.confidence} /></div>
                      <p className="text-sm text-muted-foreground mt-1">{w.why}</p>
                    </div>
                  ))}
                  <p className="text-xs text-muted-foreground">Based on {r.sampleSize} uploads, in your time zone ({r.timeZone}). Hour-by-hour audience activity is not available from YouTube's API, so this uses your publishing history. {r.disclaimer}</p>
                </CardContent></Card>
                <div className="grid gap-4 lg:grid-cols-2"><StatBars title="By weekday" stats={[...r.weekdays].sort((a, b) => Number(a.key) - Number(b.key))} /><StatBars title="By time of day" stats={r.blocks} /></div>
                {r.weekdayAudience && (
                  <Card><CardHeader><CardTitle className="text-base">When your audience watches</CardTitle><CardDescription>Share of views by weekday over the last 6 months (analytics data)</CardDescription></CardHeader>
                    <CardContent><div className="h-48" role="img" aria-label="Share of views by weekday"><ResponsiveContainer width="100%" height="100%">
                      <BarChart data={r.weekdayAudience.map((d) => ({ day: d.weekday.slice(0, 3), share: pct(d.share) }))}><CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" /><XAxis dataKey="day" stroke="hsl(var(--muted-foreground))" fontSize={11} /><YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} unit="%" width={36} /><Tooltip contentStyle={tip} /><Bar dataKey="share" name="Share of views" fill="hsl(var(--primary))" /></BarChart>
                    </ResponsiveContainer></div></CardContent></Card>
                )}
              </>
            )}
          </>
        )}
      </div>
    </AppLayout>
  );
}
