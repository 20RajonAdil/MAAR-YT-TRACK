// Called by pg_cron (see docs/cron.sql). Not user-facing: protected by a shared secret, not a JWT.
// Work is batched so each invocation stays inside Edge Function time limits and the daily API quota is respected.
import { HttpError, json, requireEnv, corsHeaders } from '../_shared/http.ts';
import { adminClient } from '../_shared/supabase.ts';
import { syncChannel } from '../_shared/sync.ts';
import { syncAnalytics } from '../_shared/analytics-sync.ts';
import { runIntelligence } from '../_shared/intelligence-run.ts';
import { generateWeeklyReport } from '../_shared/weekly-report.ts';
import { weekRange } from '../_shared/intelligence/report.ts';

const enc = new TextEncoder();
async function secretMatches(given: string, expected: string): Promise<boolean> {
  const key = await crypto.subtle.importKey('raw', enc.encode('cron-compare'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const [a, b] = await Promise.all([crypto.subtle.sign('HMAC', key, enc.encode(given)), crypto.subtle.sign('HMAC', key, enc.encode(expected))]);
  const x = new Uint8Array(a); const y = new Uint8Array(b); let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;                                       // constant-time comparison of equal-length digests
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders() });
  try {
    if (!(await secretMatches(req.headers.get('x-cron-secret') ?? '', requireEnv('CRON_SECRET')))) throw new HttpError(401, 'Unauthorised');
    const { job } = await req.json().catch(() => ({})) as { job?: string };
    const admin = adminClient(); const started = Date.now();
    const batch = Number(Deno.env.get('SCHEDULED_BATCH') ?? 8); const budgetMs = 100_000;
    const out: Record<string, unknown> = { job };

    if (job === 'maintenance') {
      const { data, error } = await admin.rpc('prune_old_data');
      if (error) throw new HttpError(500, 'Maintenance failed');
      return json({ ...out, pruned: data });
    }

    if (job === 'refresh') {
      // Channels not refreshed in the last 20 hours, oldest first. Hourly invocations work through the backlog.
      const cutoff = new Date(Date.now() - 20 * 3600_000).toISOString();
      const { data: due } = await admin.from('youtube_channels').select('id, user_id, analytics_authorized').eq('connection_status', 'active')
        .or(`last_synced_at.is.null,last_synced_at.lt.${cutoff}`).order('last_synced_at', { ascending: true, nullsFirst: true }).limit(batch);
      const results: Record<string, string> = {}; let quotaHit = false;
      for (const c of due ?? []) {
        if (Date.now() - started > budgetMs || quotaHit) break;
        try {
          await syncChannel(admin, c.id, c.user_id, false);
          if (c.analytics_authorized) { await syncAnalytics(admin, c.id, c.user_id, 28, null); await syncAnalytics(admin, c.id, c.user_id, 7, null); }
          await runIntelligence(admin, c.id, c.user_id);
          results[c.id] = 'ok';
        } catch (e) {
          if (e instanceof HttpError && e.status === 429) { quotaHit = true; results[c.id] = 'quota reached, stopping'; }
          else results[c.id] = e instanceof HttpError ? e.message : 'error';
        }
      }
      return json({ ...out, due: due?.length ?? 0, results, stoppedForQuota: quotaHit });
    }

    if (job === 'weekly') {
      const { start } = weekRange(new Date());
      const { data: channels } = await admin.from('youtube_channels').select('id, user_id').eq('connection_status', 'active').limit(500);
      const { data: have } = await admin.from('weekly_reports').select('channel_id').eq('period_start', start);
      const done = new Set((have ?? []).map((h) => h.channel_id)); const results: Record<string, string> = {};
      for (const c of (channels ?? []).filter((x) => !done.has(x.id)).slice(0, batch * 3)) {
        if (Date.now() - started > budgetMs) break;
        try { await generateWeeklyReport(admin, c.id, c.user_id); results[c.id] = 'ok'; } catch (e) { results[c.id] = e instanceof HttpError ? e.message : 'error'; }
      }
      return json({ ...out, results });
    }
    throw new HttpError(400, 'Unknown job');
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error('scheduled job failed:', e instanceof Error ? e.message : 'unknown');
    return json({ error: 'Internal error' }, 500);
  }
});
