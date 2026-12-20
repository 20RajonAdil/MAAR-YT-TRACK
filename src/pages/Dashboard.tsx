import { Eye, Users, Video as VideoIcon, Clock } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/shared/PageHeader';
import { ConnectYouTubeCard } from '@/components/shared/ConnectYouTubeCard';
import { EmptyState } from '@/components/shared/EmptyState';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Link } from 'react-router-dom';
import { useMemo } from 'react';
import { useChannels, useStatsHistory } from '@/hooks/useChannels';
import { useDailySeries, useEnsureAnalytics } from '@/hooks/useAnalytics';
import { useRecommendations } from '@/hooks/useIntelligence';
import { useNotifications } from '@/hooks/useNotifications';
import { addDays, change, sumWindow, windowRange } from '@/lib/analytics';
import { formatCount, formatDateTime } from '@/lib/format';
import { TrendingUp } from 'lucide-react';
import { SyncButton } from '@/components/shared/SyncButton';

function Metric({ label, value, icon: Icon }: { label: string; value: string; icon: typeof Eye }) {
  return (
    <Card>
      <CardContent className="p-5 flex items-center justify-between">
        <div>
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="text-2xl font-semibold text-foreground mt-1">{value}</p>
        </div>
        <Icon className="h-5 w-5 text-muted-foreground" />
      </CardContent>
    </Card>
  );
}

function TopRecommendations({ channelId }: { channelId: string }) {
  const recs = useRecommendations(channelId);
  const open = (recs.data ?? []).filter((r) => r.status === 'open').slice(0, 3);
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">What to do next</CardTitle>
        <Link to="/recommendations" className="text-sm text-primary hover:underline">All recommendations</Link>
      </CardHeader>
      <CardContent>
        {open.length === 0 ? (
          <p className="text-sm text-muted-foreground">No open recommendations yet. Press <Link to="/recommendations" className="text-primary hover:underline">Update insights</Link> to analyse your channel.</p>
        ) : (
          <ul className="space-y-3">{open.map((r) => (
            <li key={r.id} className="text-sm"><span className="inline-block min-w-8 text-primary font-medium">{r.priority_score}</span><span className="text-foreground">{r.title}</span></li>
          ))}</ul>
        )}
      </CardContent>
    </Card>
  );
}

function RecentActivity() {
  const { data } = useNotifications(5);
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Recent activity</CardTitle></CardHeader>
      <CardContent>
        {(data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Important changes, new opportunities and weekly reports will appear here.</p> : (
          <ul className="space-y-2">{data!.map((n) => (
            <li key={n.id} className="text-sm"><span className="text-foreground">{n.title}</span>{n.body && <span className="text-muted-foreground"> · {n.body}</span>}<span className="block text-xs text-muted-foreground">{formatDateTime(n.created_at)}</span></li>
          ))}</ul>
        )}
      </CardContent>
    </Card>
  );
}

function RecentPerformance({ channelId, authorized }: { channelId: string; authorized: boolean }) {
  useEnsureAnalytics(channelId, null, 28, authorized);
  const daily = useDailySeries(channelId, null);
  const stats = useMemo(() => {
    if (!daily.end || daily.rows.length === 0) return null;
    const cur = windowRange(daily.end, 28);
    const prev = windowRange(addDays(cur.start, -1), 28);
    return { c: sumWindow(daily.rows, cur.start, cur.end), p: sumWindow(daily.rows, prev.start, prev.end) };
  }, [daily.rows, daily.end]);

  if (!authorized) return null;
  const fmt = (c: ReturnType<typeof change>) => (c.pct === null ? 'new' : `${c.pct > 0 ? '+' : ''}${c.pct.toFixed(1)}% vs previous 28 days${c.lowVolume ? ' (low volume)' : ''}`);
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">Last 28 days</CardTitle>
        <Link to="/analytics" className="text-sm text-primary hover:underline">Full analytics</Link>
      </CardHeader>
      <CardContent>
        {!stats ? (
          <p className="text-sm text-muted-foreground">{daily.isLoading ? 'Loading analytics…' : 'Analytics are being fetched. Check back in a moment.'}</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-3">
            {[
              { label: 'Views', v: formatCount(stats.c.views), ch: change(stats.c.views, stats.p.views) },
              { label: 'Watch time (hours)', v: formatCount(Math.round(stats.c.watchHours)), ch: change(stats.c.watchHours, stats.p.watchHours) },
              { label: 'Net subscribers', v: `${stats.c.netSubscribers > 0 ? '+' : ''}${formatCount(stats.c.netSubscribers)}`, ch: change(stats.c.netSubscribers, stats.p.netSubscribers, 10) },
            ].map((m) => (
              <div key={m.label}>
                <p className="text-sm text-muted-foreground">{m.label}</p>
                <p className="text-xl font-semibold text-foreground">{m.v}</p>
                <p className="text-xs text-muted-foreground">{fmt(m.ch)}</p>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function Dashboard() {
  const { data: channels, isLoading, error } = useChannels();
  const channel = channels?.[0];
  const { data: history } = useStatsHistory(channel?.id);

  return (
    <AppLayout>
      <div className="space-y-6 max-w-6xl">
        <PageHeader title="Dashboard" description={channel ? channel.title : 'Your channel overview'}>
          {channel && <div><SyncButton channelId={channel.id} /></div>}
        </PageHeader>

        {isLoading && <Skeleton className="h-40 w-full" />}
        {error && <p role="alert" className="text-sm text-destructive">Could not load channels: {error.message}</p>}
        {!isLoading && !error && !channel && <ConnectYouTubeCard />}

        {channel && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Metric label="Subscribers" icon={Users} value={channel.hidden_subscriber_count ? 'Hidden' : formatCount(channel.subscriber_count)} />
              <Metric label="Total views" icon={Eye} value={formatCount(channel.view_count)} />
              <Metric label="Videos" icon={VideoIcon} value={formatCount(channel.video_count)} />
              <Metric label="Last synced" icon={Clock} value={formatDateTime(channel.last_synced_at)} />
            </div>

            <RecentPerformance channelId={channel.id} authorized={channel.analytics_authorized} />

            <div className="grid gap-4 lg:grid-cols-2"><TopRecommendations channelId={channel.id} /><RecentActivity /></div>

            <Card>
              <CardHeader><CardTitle className="text-base">Channel growth</CardTitle></CardHeader>
              <CardContent>
                {history && history.length >= 2 ? (
                  <div className="h-64" role="img" aria-label="Subscriber growth over time">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={history}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                        <XAxis dataKey="snapshot_date" stroke="hsl(var(--muted-foreground))" fontSize={12} />
                        <YAxis stroke="hsl(var(--muted-foreground))" fontSize={12} />
                        <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))' }} />
                        <Area type="monotone" dataKey="subscribers" stroke="hsl(var(--primary))" fill="hsl(var(--primary) / 0.15)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <EmptyState icon={TrendingUp} title="History is still building"
                    description="Growth charts need at least two daily snapshots. They are recorded automatically once syncing is live." />
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </AppLayout>
  );
}
