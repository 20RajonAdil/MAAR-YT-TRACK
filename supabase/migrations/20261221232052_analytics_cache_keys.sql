-- Stage 3: make analytics rows idempotent (safe to re-fetch) and queryable by window size.
-- NULL video_id means "channel-level"; video_key folds NULL into a constant so a UNIQUE
-- constraint (which treats NULLs as distinct) can still deduplicate channel-level rows.

alter table public.analytics_snapshots
  add column window_days smallint,
  add column video_key uuid generated always as
    (coalesce(video_id, '00000000-0000-0000-0000-000000000000'::uuid)) stored,
  add constraint analytics_snapshots_cache_key
    unique (channel_id, video_key, dimension, period_start, period_end);

alter table public.traffic_source_reports
  add column window_days smallint,
  add column video_key uuid generated always as
    (coalesce(video_id, '00000000-0000-0000-0000-000000000000'::uuid)) stored,
  add constraint traffic_source_reports_cache_key
    unique (channel_id, video_key, source_type, period_start, period_end);

create index analytics_snapshots_window_idx
  on public.analytics_snapshots (channel_id, video_key, dimension, window_days, period_end desc);
create index traffic_source_reports_window_idx
  on public.traffic_source_reports (channel_id, video_key, window_days, period_end desc);
