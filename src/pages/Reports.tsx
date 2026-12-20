import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText } from 'lucide-react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/shared/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import { ConnectYouTubeCard } from '@/components/shared/ConnectYouTubeCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useChannels } from '@/hooks/useChannels';
import { useGenerateReport, useReports, type Pair, type WeeklyReport } from '@/hooks/useReports';
import { trafficLabel } from '@/lib/analytics';
import { formatCount, formatDate } from '@/lib/format';

const Section = ({ title, available, note, children }: { title: string; available: boolean; note?: string; children?: React.ReactNode }) => (
  <Card><CardHeader><CardTitle className="text-base">{title}</CardTitle></CardHeader><CardContent className="text-sm">
    {available ? <>{children}{note && <p className="text-muted-foreground">{note}</p>}</> : <p className="text-muted-foreground">{note ?? 'Not available.'}</p>}
  </CardContent></Card>
);
const Stat = ({ label, p, suffix = '' }: { label: string; p: Pair; suffix?: string }) => (
  <div><p className="text-muted-foreground">{label}</p><p className="text-xl font-semibold text-foreground">{formatCount(Math.round(p.current))}{suffix}</p>
    <p className="text-xs text-muted-foreground">{p.changePct === null ? `previous week ${formatCount(Math.round(p.previous))}` : `${p.changePct >= 0 ? '+' : ''}${p.changePct}% vs previous week`}</p></div>
);

function ReportView({ r }: { r: WeeklyReport }) {
  return (
    <div className="space-y-4">
      <p className="text-foreground font-medium">{r.headline}</p>
      <Section title="Performance" available={r.summary.available} note={r.summary.note}>
        {r.summary.views && <div className="grid grid-cols-3 gap-4"><Stat label="Views" p={r.summary.views} /><Stat label="Watch time" p={r.summary.watchHours!} suffix=" h" /><Stat label="Net subscribers" p={r.summary.netSubscribers!} /></div>}
      </Section>
      <Section title="Subscribers" available={r.subscribers.available} note={r.subscribers.note}>
        {r.subscribers.change !== undefined && <p>{formatCount(r.subscribers.start)} → {formatCount(r.subscribers.end)} ({r.subscribers.change >= 0 ? '+' : ''}{r.subscribers.change}). Public subscriber counts are rounded by YouTube.</p>}
      </Section>
      <Section title="Uploads this week" available note={r.uploads.note}>
        <ul className="space-y-1">{r.uploads.videos?.map((v) => <li key={v.id}><Link className="text-primary hover:underline" to={`/videos/${v.id}`}>{v.title}</Link> <Badge variant="outline">{v.type === 'short' ? 'Short' : 'Long-form'}</Badge> <span className="text-muted-foreground">{formatCount(v.views)} views so far</span></li>)}</ul>
      </Section>
      <Section title="Videos that gained the most views" available={r.topVideos.available} note={r.topVideos.note}>
        <ol className="space-y-1 list-decimal pl-5">{r.topVideos.videos?.map((v) => <li key={v.id}><Link className="text-primary hover:underline" to={`/videos/${v.id}`}>{v.title}</Link> <span className="text-muted-foreground">+{formatCount(v.gain)}</span></li>)}</ol>
      </Section>
      <Section title="Traffic sources" available={r.traffic.available} note={r.traffic.note}>
        <ul className="space-y-1">{r.traffic.sources?.map((s) => <li key={s.source}>{trafficLabel(s.source)}: {formatCount(s.views)} views ({Math.round(s.share * 100)}%{s.previousShare !== null ? `, was ${Math.round(s.previousShare * 100)}%` : ''})</li>)}</ul>
      </Section>
      <Section title="Unusual changes" available note={r.unusual.note}>
        <ul className="space-y-2">{r.unusual.findings?.map((f, i) => <li key={i}><Badge variant="outline">{f.severity}</Badge> <strong>{f.title}.</strong> {f.observed}{f.videoId && <> <Link className="text-primary hover:underline" to={`/videos/${f.videoId}`}>View</Link></>}</li>)}</ul>
      </Section>
      <Section title="Keyword opportunities" available={r.keywords.available} note={r.keywords.note}>
        <ul className="space-y-1">{r.keywords.items?.map((k) => <li key={k.phrase}><strong>{k.phrase}</strong> <span className="text-muted-foreground">score {k.score}, from "{k.seed}"</span></li>)}</ul>
      </Section>
      <Section title="Recommended next steps" available={r.recommendations.available} note={r.recommendations.note}>
        <ol className="space-y-2 list-decimal pl-5">{r.recommendations.items?.map((x) => <li key={x.title}><strong>{x.title}</strong> <span className="text-muted-foreground">(priority {x.priority})</span><br />{x.rationale}</li>)}</ol>
      </Section>
    </div>
  );
}

export default function Reports() {
  const { data: channels, isLoading } = useChannels();
  const channel = channels?.[0];
  const reports = useReports(channel?.id);
  const gen = useGenerateReport(channel?.id);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => { if (!sel && reports.data?.[0]) setSel(reports.data[0].id); }, [reports.data, sel]);
  const current = reports.data?.find((r) => r.id === sel);

  return (
    <AppLayout>
      <div className="space-y-6 max-w-5xl">
        <PageHeader title="Weekly reports" description="A summary of each full week (Monday to Sunday, UTC)">
          {channel && <div><Button size="sm" disabled={gen.isPending} onClick={() => gen.mutate(undefined, { onSuccess: () => toast.success('Report generated'), onError: (e) => toast.error(e.message) })}>{gen.isPending ? 'Building…' : 'Generate last week\'s report'}</Button></div>}
        </PageHeader>
        {isLoading && <Skeleton className="h-40 w-full" />}
        {!isLoading && !channel && <ConnectYouTubeCard />}
        {channel && reports.isLoading && <Skeleton className="h-40 w-full" />}
        {channel && !reports.isLoading && (reports.data ?? []).length === 0 && <EmptyState icon={FileText} title="No reports yet" description="Reports are created automatically every Monday once scheduled jobs are set up. You can also generate last week's report now." />}
        {current && (
          <div className="grid gap-4 md:grid-cols-[200px_1fr]">
            <ul className="space-y-1" aria-label="Report weeks">{reports.data!.map((r) => <li key={r.id}><button onClick={() => setSel(r.id)} className={`w-full text-left text-sm px-2 py-1.5 hover:bg-muted/50 ${r.id === sel ? 'text-primary bg-muted/50' : 'text-foreground'}`}>{formatDate(r.period_start)} – {formatDate(r.period_end)}</button></li>)}</ul>
            <ReportView r={current.content} />
          </div>
        )}
      </div>
    </AppLayout>
  );
}
