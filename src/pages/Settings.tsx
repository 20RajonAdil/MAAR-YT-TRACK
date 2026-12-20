import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/shared/PageHeader';
import { ConnectYouTubeButton, ConnectYouTubeCard } from '@/components/shared/ConnectYouTubeCard';
import { SyncButton } from '@/components/shared/SyncButton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useChannels } from '@/hooks/useChannels';
import { invoke, useDisconnectChannel, useSyncChannel } from '@/hooks/useYouTube';
import { formatDateTime } from '@/lib/format';

const ERROR_MESSAGES: Record<string, string> = {
  access_denied: 'Google access was cancelled. Nothing was connected.',
  missing_youtube_permission: 'The YouTube permission was not granted. Please tick it on the Google consent screen.',
  no_channel: 'That Google account has no YouTube channel.',
  no_refresh_token: 'Google did not return long-term access. Please try connecting again.',
  invalid_state: 'The connection link expired. Please try again.',
};

export default function Settings() {
  const { user, profile, refreshProfile, signOut } = useAuth();
  const { data: channels } = useChannels();
  const qc = useQueryClient();
  const sync = useSyncChannel();
  const disconnect = useDisconnectChannel();
  const [params, setParams] = useSearchParams();
  const [displayName, setDisplayName] = useState('');
  const [timezone, setTimezone] = useState('UTC');
  const [saving, setSaving] = useState(false);
  const pendingInitialSync = useRef(false);
  const nav = useNavigate();
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (profile) { setDisplayName(profile.display_name ?? ''); setTimezone(profile.timezone); }
  }, [profile]);

  // Handle the redirect back from Google.
  useEffect(() => {
    const status = params.get('youtube');
    if (!status) return;
    if (status === 'connected') {
      toast.success('YouTube connected. Importing your videos…');
      pendingInitialSync.current = true;
      void qc.invalidateQueries({ queryKey: ['channels'] });
    } else {
      toast.error(ERROR_MESSAGES[params.get('reason') ?? ''] ?? 'Could not connect YouTube. Please try again.');
    }
    setParams({}, { replace: true });
  }, [params, setParams, qc]);

  // First import for freshly connected channels.
  useEffect(() => {
    if (!pendingInitialSync.current || !channels) return;
    const fresh = channels.filter((c) => !c.last_synced_at && c.connection_status === 'active');
    if (fresh.length === 0) return;
    pendingInitialSync.current = false;
    void (async () => {
      for (const c of fresh) {
        try {
          const r = await sync.mutateAsync(c.id);
          toast.success(`Imported ${r.videos} videos from ${c.title}`);
        } catch (e) {
          toast.error(e instanceof Error ? e.message : 'Sync failed');
        }
      }
    })();
  }, [channels, sync]);

  const save = async () => {
    if (!user) return;
    setSaving(true);
    const { error } = await supabase.from('profiles').update({ display_name: displayName.trim() || null, timezone: timezone.trim() || 'UTC' }).eq('id', user.id);
    setSaving(false);
    if (error) return toast.error(error.message);
    await refreshProfile();
    toast.success('Profile saved');
  };

  const deleteAccount = async () => {
    setDeleting(true);
    try {
      await invoke('delete-account', { confirm: 'DELETE' });
      await supabase.auth.signOut();
      toast.success('Your account and all stored data were deleted.');
      nav('/auth', { replace: true });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not delete the account');
      setDeleting(false);
    }
  };

  const doDisconnect = (id: string) =>
    disconnect.mutate(id, {
      onSuccess: (r) => toast.success(r.revoked_at_google ? 'Disconnected. Access revoked and data deleted.' : 'Data deleted. Google could not confirm revocation; you can also remove access at myaccount.google.com/permissions.'),
      onError: (e) => toast.error(e.message),
    });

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
              <>
                {channels.map((c) => (
                  <div key={c.id} className="border border-border p-3 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-foreground truncate">{c.title}</p>
                        <p className="text-xs text-muted-foreground">{c.custom_url ?? c.yt_channel_id} · last synced {formatDateTime(c.last_synced_at)}</p>
                      </div>
                      <div className="flex gap-2 shrink-0">
                        <Badge variant="outline">{c.connection_status}</Badge>
                        <Badge variant="outline">{c.analytics_authorized ? 'Analytics on' : 'No analytics access'}</Badge>
                      </div>
                    </div>
                    {c.connection_status !== 'active' && (
                      <p className="text-sm text-destructive" role="alert">Google access for this channel is no longer valid. Reconnect to resume syncing.</p>
                    )}
                    {!c.analytics_authorized && c.connection_status === 'active' && (
                      <p className="text-xs text-muted-foreground">The analytics permission was not granted, so traffic and retention reports will be unavailable. Reconnect and tick every permission to enable them.</p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {c.connection_status === 'active' ? <SyncButton channelId={c.id} /> : <ConnectYouTubeButton label="Reconnect" />}
                      <AlertDialog>
                        <AlertDialogTrigger asChild><Button variant="outline" size="sm" disabled={disconnect.isPending}>Disconnect</Button></AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Disconnect {c.title}?</AlertDialogTitle>
                            <AlertDialogDescription>
                              This revokes MAAR YT Track's access at Google and permanently deletes this channel's stored videos,
                              snapshots, keyword research, assessments and recommendations. It cannot be undone.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction onClick={() => doDisconnect(c.id)}>Disconnect and delete data</AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </div>
                ))}
                <ConnectYouTubeButton label="Connect another channel" />
              </>
            ) : (
              <ConnectYouTubeCard />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Account</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <Button variant="outline" onClick={() => void signOut()}>Sign out</Button>
            <div className="border border-destructive/40 p-3 space-y-2">
              <p className="text-sm font-medium text-foreground">Delete account</p>
              <p className="text-xs text-muted-foreground">Revokes access at Google for every connected channel and permanently deletes your account and everything stored for it: videos, analytics, research, reports, chats and notifications. This cannot be undone.</p>
              <AlertDialog onOpenChange={() => setConfirmText('')}>
                <AlertDialogTrigger asChild><Button variant="outline" size="sm" className="text-destructive">Delete my account…</Button></AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete your account?</AlertDialogTitle>
                    <AlertDialogDescription>Type <strong>DELETE</strong> to confirm. Everything will be permanently removed.</AlertDialogDescription>
                  </AlertDialogHeader>
                  <Input aria-label="Type DELETE to confirm" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction disabled={confirmText !== 'DELETE' || deleting} onClick={(e) => { e.preventDefault(); void deleteAccount(); }}>{deleting ? 'Deleting…' : 'Delete everything'}</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </CardContent>
        </Card>
      </div>
    </AppLayout>
  );
}
