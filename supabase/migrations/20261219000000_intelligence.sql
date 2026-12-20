-- Stage 4: intelligence engine storage.

-- Per-video daily counters captured at each sync. Powers video trend / anomaly detection and
-- before-vs-after evaluation of recommendations, without spending Analytics API quota.
create table public.video_stats_snapshots (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.videos (id) on delete cascade,
  channel_id uuid not null references public.youtube_channels (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  snapshot_date date not null,
  view_count bigint,
  like_count bigint,
  comment_count bigint,
  created_at timestamptz not null default now(),
  unique (video_id, snapshot_date)
);
create index video_stats_snapshots_channel_idx on public.video_stats_snapshots (channel_id, snapshot_date desc);
create index video_stats_snapshots_user_idx on public.video_stats_snapshots (user_id);

-- Channel-level computed results (upload-time windows, health findings, ...), one row per kind.
create table public.channel_insights (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.youtube_channels (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  payload jsonb not null,
  computed_at timestamptz not null default now(),
  unique (channel_id, kind)
);
create index channel_insights_user_idx on public.channel_insights (user_id);

alter table public.keyword_research add column seed_norm text;
create index keyword_research_seed_idx on public.keyword_research (user_id, seed_norm, created_at desc);

-- One recommendation row per (channel, dedupe_key): the engine updates it in place instead of duplicating.
alter table public.recommendations
  add column dedupe_key text,
  add column acted_at timestamptz,
  add constraint recommendations_dedupe unique (channel_id, dedupe_key);

-- Record when the creator last changed a recommendation's status (used to measure what happened afterwards).
create or replace function public.recommendations_track_status()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status is distinct from old.status then new.acted_at = now(); end if;
  return new;
end $$;
create trigger recommendations_status_change before update on public.recommendations
  for each row execute function public.recommendations_track_status();

alter table public.video_stats_snapshots enable row level security;
alter table public.channel_insights enable row level security;
create policy "video_stats_select_own" on public.video_stats_snapshots for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "channel_insights_select_own" on public.channel_insights for select to authenticated
  using ((select auth.uid()) = user_id);
grant select on public.video_stats_snapshots, public.channel_insights to authenticated;
