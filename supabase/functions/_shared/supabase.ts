import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { HttpError, requireEnv } from './http.ts';

/** Service-role client: bypasses RLS. Server-side only, and always scope queries by user_id yourself. */
export function adminClient(): SupabaseClient {
  return createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Resolve the calling user from their JWT. Throws 401 if missing or invalid. */
export async function requireUser(req: Request): Promise<{ id: string }> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) throw new HttpError(401, 'Not signed in');
  const client = createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_ANON_KEY'), {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw new HttpError(401, 'Not signed in');
  return { id: data.user.id };
}
