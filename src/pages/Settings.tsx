import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/shared/PageHeader';
import { ConnectYouTubeCard } from '@/components/shared/ConnectYouTubeCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useChannels } from '@/hooks/useChannels';

export default function Settings() {
  const { user, profile, refreshProfile, signOut } = useAuth();
  const { data: channels } = useChannels();
  const [displayName, setDisplayName] = useState('');
  const [timezone, setTimezone] = useState('UTC');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.display_name ?? '');
      setTimezone(profile.timezone);
    }
  }, [profile]);

  const save = async () => {
    if (!user) return;
    setSaving(true);
    const { error } = await supabase.from('profiles').update({ display_name: displayName.trim() || null, timezone: timezone.trim() || 'UTC' }).eq('id', user.id);
    setSaving(false);
    if (error) return toast.error(error.message);
    await refreshProfile();
    toast.success('Profile saved');
  };

  return (
    <AppLayout>
      <div className="space-y-6 max-w-3xl">
        <PageHeader title="Settings" description="Profile, connected channels and account" />

        <Card>
          <CardHeader><CardTitle className="text-base">Profile</CardTitle><CardDescription>{profile?.email}</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="display-name">Display name</Label>
              <Input id="display-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={80} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="timezone">Time zone (IANA, e.g. Europe/London)</Label>
              <Input id="timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)} maxLength={64} />
            </div>
            <Button onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Connected channels</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {channels && channels.length > 0 ? (
              channels.map((c) => (
                <div key={c.id} className="flex items-center justify-between border border-border p-3">
                  <div><p className="font-medium text-foreground">{c.title}</p><p className="text-xs text-muted-foreground">{c.custom_url ?? c.yt_channel_id}</p></div>
                  <Badge variant="outline">{c.connection_status}</Badge>
                </div>
              ))
            ) : (
              <ConnectYouTubeCard />
            )}
            <p className="text-xs text-muted-foreground">Disconnecting a channel (revoking Google access and deleting its stored data) is added in Stage 2.</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Account</CardTitle></CardHeader>
          <CardContent><Button variant="outline" onClick={() => void signOut()}>Sign out</Button></CardContent>
        </Card>
      </div>
    </AppLayout>
  );
}
