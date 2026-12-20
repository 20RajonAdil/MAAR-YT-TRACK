import { Youtube } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useConnectYouTube } from '@/hooks/useYouTube';

export function ConnectYouTubeButton({ label = 'Connect YouTube' }: { label?: string }) {
  const connect = useConnectYouTube();
  return (
    <Button className="gap-2" disabled={connect.isPending}
      onClick={() => connect.mutate(undefined, { onError: (e) => toast.error(e.message) })}>
      <Youtube className="h-4 w-4" />{connect.isPending ? 'Opening Google…' : label}
    </Button>
  );
}

export function ConnectYouTubeCard() {
  return (
    <Card>
      <CardContent className="flex flex-col items-center text-center py-12 gap-3">
        <div className="bg-muted/50 p-4"><Youtube className="h-8 w-8 text-muted-foreground" /></div>
        <p className="font-medium text-foreground">Connect your YouTube channel</p>
        <p className="text-sm text-muted-foreground max-w-md">
          MAAR YT Track asks for <strong>read-only</strong> access to your channel and its analytics. It can never
          upload, edit or delete anything. You can disconnect at any time, which revokes access and deletes stored data.
        </p>
        <ConnectYouTubeButton />
      </CardContent>
    </Card>
  );
}
