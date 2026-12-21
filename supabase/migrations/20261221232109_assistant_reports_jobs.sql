-- Stage 5: notification de-duplication and data-retention policy.

alter table public.notifications
  add column dedupe_key text,
  add constraint notifications_dedupe unique (user_id, dedupe_key);

-- Retention: keeps storage and database cost bounded. Called by the scheduled `maintenance` job (service role only).
--   video counter snapshots 120 days (need 14 days before/after a recommendation for outcome checks)
--   analytics and traffic reports 400 days, assessments and keyword history 365 days
--   read notifications 90 days, assistant messages 180 days
create or replace function public.prune_old_data()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb := '{}'::jsonb; n bigint;
begin
  delete from public.video_stats_snapshots where snapshot_date < current_date - 120;
  get diagnostics n = row_count; r := r || jsonb_build_object('video_stats_snapshots', n);
  delete from public.analytics_snapshots where fetched_at < now() - interval '400 days';
  get diagnostics n = row_count; r := r || jsonb_build_object('analytics_snapshots', n);
  delete from public.traffic_source_reports where period_end < current_date - 400;
  get diagnostics n = row_count; r := r || jsonb_build_object('traffic_source_reports', n);
  delete from public.video_assessments where created_at < now() - interval '365 days';
  get diagnostics n = row_count; r := r || jsonb_build_object('video_assessments', n);
  delete from public.keyword_research where created_at < now() - interval '365 days';
  get diagnostics n = row_count; r := r || jsonb_build_object('keyword_research', n);
  delete from public.notifications where read_at is not null and read_at < now() - interval '90 days';
  get diagnostics n = row_count; r := r || jsonb_build_object('notifications', n);
  delete from public.assistant_messages where created_at < now() - interval '180 days';
  get diagnostics n = row_count; r := r || jsonb_build_object('assistant_messages', n);
  return r;
end $$;
revoke execute on function public.prune_old_data() from public, anon, authenticated;
grant execute on function public.prune_old_data() to service_role;
