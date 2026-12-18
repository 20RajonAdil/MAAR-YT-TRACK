import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Activity } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { isSupabaseConfigured } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" className="h-4 w-4" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.5-4.1 7-10.2 7-17.6z" />
      <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}

export default function Auth() {
  const { user, isLoading, signInWithGoogle } = useAuth();
  const [busy, setBusy] = useState(false);

  if (!isLoading && user) return <Navigate to="/dashboard" replace />;

  const handleGoogle = async () => {
    setBusy(true);
    const { error } = await signInWithGoogle();
    if (error) {
      toast.error(error.message);
      setBusy(false);
    }
  };

  return (
    <div className="dark min-h-screen flex items-center justify-center bg-background bg-dot-pattern p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="mx-auto mb-2 p-2 rounded-lg bg-primary/10 w-fit"><Activity className="h-7 w-7 text-primary" /></div>
          <CardTitle className="text-2xl">MAAR YT Track</CardTitle>
          <CardDescription>Understand your channel. Find your next opportunity.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!isSupabaseConfigured && (
            <p className="text-sm text-destructive border border-destructive/40 p-3" role="alert">
              Supabase is not configured. Copy <code>.env.example</code> to <code>.env.local</code> and set your project URL and key.
            </p>
          )}
          <Button className="w-full gap-2" size="lg" onClick={() => void handleGoogle()} disabled={busy || !isSupabaseConfigured}>
            <GoogleIcon />{busy ? 'Redirecting…' : 'Continue with Google'}
          </Button>
          <p className="text-xs text-muted-foreground text-center">
            Signing in only shares your name, email and avatar. Access to your YouTube data is a separate permission
            you choose to grant later and can revoke at any time.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
