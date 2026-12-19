import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/shared/PageHeader';
import { ConnectYouTubeCard } from '@/components/shared/ConnectYouTubeCard';
import { AnalyticsPanel } from '@/components/analytics/AnalyticsPanel';
import { Skeleton } from '@/components/ui/skeleton';
import { useChannels } from '@/hooks/useChannels';

export default function Analytics() {
  const { data: channels, isLoading } = useChannels();
  const channel = channels?.[0];
  return (
    <AppLayout>
      <div className="space-y-6 max-w-6xl">
        <PageHeader title="Analytics" description={channel ? `${channel.title}: traffic, audience and performance` : 'Traffic, audience and performance'} />
        {isLoading && <Skeleton className="h-64 w-full" />}
        {!isLoading && !channel && <ConnectYouTubeCard />}
        {channel && <AnalyticsPanel key={channel.id} channelId={channel.id} analyticsAuthorized={channel.analytics_authorized} />}
      </div>
    </AppLayout>
  );
}
