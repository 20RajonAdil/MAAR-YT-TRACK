import { Youtube } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

/** Stage 1 placeholder: the real OAuth flow (extra YouTube scopes, server-side tokens) lands in Stage 2. */
export function ConnectYouTubeCard() {
  return (
    <Card>
      <CardContent className="flex flex-col items-center text-center py-12 gap-3">
        <div className="bg-muted/50 p-4"><Youtube className="h-8 w-8 text-muted-foreground" /></div>
        <p className="font-medium text-foreground">No YouTube channel connected yet</p>
        <p className="text-sm text-muted-foreground max-w-md">
          Signing in with Google only identifies you. To analyse a channel you will grant a separate, revocable
          YouTube permission. That connection step is built in Stage 2.
        </p>
        <Button disabled className="gap-2"><Youtube className="h-4 w-4" />Connect YouTube (Stage 2)</Button>
      </CardContent>
    </Card>
  );
}
