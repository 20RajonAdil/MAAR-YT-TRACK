import { RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useSyncChannel } from '@/hooks/useYouTube';

export function SyncButton({ channelId }: { channelId: string }) {
  const sync = useSyncChannel();
  const run = () =>
    sync.mutate(channelId, {
      onSuccess: (r) => {
        if (r.throttled) toast.info('Already synced in the last 10 minutes. Data is up to date.');
        else toast.success(`Synced ${r.videos} videos${r.truncated ? ' (most recent 1,000)' : ''}`);
      },
      onError: (e) => toast.error(e.message),
    });
  return (
    <Button variant="outline" size="sm" className="gap-2" onClick={run} disabled={sync.isPending}>
      <RefreshCw className={`h-4 w-4 ${sync.isPending ? 'animate-spin' : ''}`} />{sync.isPending ? 'Syncing…' : 'Sync now'}
    </Button>
  );
}
