-- MAAR YT Track: scheduled jobs (run ONCE in the Supabase SQL editor after deploying the `scheduled-jobs` function).
-- Replace the two placeholders. The secret must equal the CRON_SECRET you set with `supabase secrets set CRON_SECRET=...`.
-- Generate one with:  openssl rand -base64 32

create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('https://YOUR_PROJECT_REF.supabase.co', 'project_url');
select vault.create_secret('YOUR_CRON_SECRET', 'cron_secret');

-- Hourly: refresh channels not synced in the last 20 hours (sync, analytics, intelligence), oldest first, in small batches.
select cron.schedule('maar-refresh', '17 * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/scheduled-jobs',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{"job":"refresh"}'::jsonb, timeout_milliseconds := 120000);
$$);

-- Mondays and Tuesdays, hourly from 06:00 UTC: build last week's report for any channel that does not have one yet.
select cron.schedule('maar-weekly', '43 6-23 * * 1,2', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/scheduled-jobs',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{"job":"weekly"}'::jsonb, timeout_milliseconds := 120000);
$$);

-- Daily 03:30 UTC: data retention (see supabase/migrations/..._assistant_reports_jobs.sql).
select cron.schedule('maar-maintenance', '30 3 * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/scheduled-jobs',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{"job":"maintenance"}'::jsonb, timeout_milliseconds := 60000);
$$);

-- Inspect:  select * from cron.job;   select * from cron.job_run_details order by start_time desc limit 20;
-- Remove:   select cron.unschedule('maar-refresh');
