import { Eye, Users, Video as VideoIcon, Clock } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/shared/PageHeader';
import { ConnectYouTubeCard } from '@/components/shared/ConnectYouTubeCard';
import { EmptyState } from '@/components/shared/EmptyState';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useChannels, useStatsHistory } from '@/hooks/useChannels';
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
