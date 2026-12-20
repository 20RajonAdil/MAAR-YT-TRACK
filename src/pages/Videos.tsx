import { Video as VideoIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/shared/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import { ConnectYouTubeCard } from '@/components/shared/ConnectYouTubeCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useChannels, useVideos } from '@/hooks/useChannels';
import { SyncButton } from '@/components/shared/SyncButton';
import { formatCount, formatDate } from '@/lib/format';

export default function Videos() {
  const { data: channels, isLoading: loadingChannels } = useChannels();
  const channel = channels?.[0];
  const { data: all, isLoading: loadingVideos, error } = useVideos(channel?.id);
  const [format, setFormat] = useState<'all' | 'long' | 'short'>('all');
  const videos = useMemo(() => (all ?? []).filter((v) => format === 'all' || v.video_type === format), [all, format]);
  const typical = (t: 'long' | 'short') => { const xs = (all ?? []).filter((v) => v.video_type === t).map((v) => v.view_count ?? 0).sort((a, b) => a - b); return xs.length ? xs[Math.floor(xs.length / 2)] : null; };

  return (
    <AppLayout>
      <div className="space-y-6 max-w-6xl">
        <PageHeader title="My Videos" description="Long-form videos and Shorts from your connected channel">
          {channel && <div><SyncButton channelId={channel.id} /></div>}
        </PageHeader>
        {(loadingChannels || loadingVideos) && <Skeleton className="h-48 w-full" />}
        {error && <p role="alert" className="text-sm text-destructive">Could not load videos: {error.message}</p>}
        {!loadingChannels && !channel && <ConnectYouTubeCard />}
        {channel && all && all.length > 0 && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Format">
            {(['all', 'long', 'short'] as const).map((f) => <Button key={f} size="sm" variant={format === f ? 'default' : 'outline'} aria-pressed={format === f} onClick={() => setFormat(f)}>{f === 'all' ? 'All' : f === 'long' ? 'Long-form' : 'Shorts'}</Button>)}
            <span className="text-xs text-muted-foreground ml-2">Typical views: long-form {typical('long') === null ? '—' : formatCount(typical('long'))} · Shorts {typical('short') === null ? '—' : formatCount(typical('short'))} (compared separately because they behave differently)</span>
          </div>
        )}
        {channel && videos && videos.length === 0 && (
          <EmptyState icon={VideoIcon} title="No videos synced yet" description="Videos appear here after the first channel sync." />
        )}
        {videos && videos.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {videos.map((v) => (
              <Link key={v.id} to={`/videos/${v.id}`} className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><Card className="overflow-hidden h-full hover:border-primary/50 transition-colors">
                {v.thumbnail_url && <img src={v.thumbnail_url} alt="" loading="lazy" className="aspect-video w-full object-cover" />}
                <CardContent className="p-4 space-y-2">
                  <p className="font-medium text-foreground line-clamp-2">{v.title}</p>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Badge variant="outline">{v.video_type === 'short' ? 'Short' : v.video_type === 'long' ? 'Long-form' : 'Video'}</Badge>
                    <span>{formatDate(v.published_at)}</span>
                    <span className="ml-auto">{formatCount(v.view_count)} views</span>
                  </div>
                </CardContent>
              </Card></Link>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
