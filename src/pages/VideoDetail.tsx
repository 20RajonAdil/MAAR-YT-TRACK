import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { AppLayout } from '@/components/layout/AppLayout';
import { ContentAnalysis } from '@/components/intelligence/ContentAnalysis';
import { AnalyticsPanel } from '@/components/analytics/AnalyticsPanel';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { supabase } from '@/integrations/supabase/client';
import { useChannels } from '@/hooks/useChannels';
import { formatCount, formatDate } from '@/lib/format';

export default function VideoDetail() {
  const { videoId } = useParams<{ videoId: string }>();
  const { data: channels } = useChannels();
  const { data: video, isLoading, error } = useQuery({
    queryKey: ['video', videoId],
    enabled: Boolean(videoId),
    queryFn: async () => {
      const { data, error } = await supabase.from('videos').select('*').eq('id', videoId!).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const channel = channels?.find((c) => c.id === video?.channel_id);

  return (
    <AppLayout>
      <div className="space-y-6 max-w-6xl">
        <Link to="/videos" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />My Videos</Link>
        {isLoading && <Skeleton className="h-40 w-full" />}
        {error && <p role="alert" className="text-sm text-destructive">Could not load this video: {error.message}</p>}
        {!isLoading && !error && !video && <p className="text-muted-foreground">Video not found.</p>}
        {video && (
          <>
            <Card><CardContent className="p-4 flex flex-col sm:flex-row gap-4">
              {video.thumbnail_url && <img src={video.thumbnail_url} alt="" className="w-full sm:w-64 aspect-video object-cover" />}
              <div className="space-y-2 min-w-0">
                <h1 className="text-xl font-semibold text-foreground">{video.title}</h1>
                <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <Badge variant="outline">{video.video_type === 'short' ? 'Short' : video.video_type === 'long' ? 'Long-form' : video.video_type === 'live' ? 'Live' : 'Video'}</Badge>
                  <span>Published {formatDate(video.published_at)}</span>
                  <span>{formatCount(video.view_count)} views · {formatCount(video.like_count)} likes · {formatCount(video.comment_count)} comments</span>
                  <a className="inline-flex items-center gap-1 hover:text-foreground" href={`https://www.youtube.com/watch?v=${video.yt_video_id}`} target="_blank" rel="noopener noreferrer">Watch on YouTube <ExternalLink className="h-3 w-3" /></a>
                </div>
                {video.description && <p className="text-sm text-muted-foreground line-clamp-3 whitespace-pre-line">{video.description}</p>}
              </div>
            </CardContent></Card>
            <ContentAnalysis videoId={video.id} videoTitle={video.title} initialNotes={video.creator_notes} />
            {channel && <AnalyticsPanel key={video.id} channelId={channel.id} videoId={video.id} analyticsAuthorized={channel.analytics_authorized} />}
          </>
        )}
      </div>
    </AppLayout>
  );
}
