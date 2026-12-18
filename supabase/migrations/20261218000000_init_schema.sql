-- MAAR YT Track — initial schema (Stage 1)
-- Security model:
--   * Every user-data table has Row Level Security enabled.
--   * Tables written only by the backend (Edge Functions using the service role)
--     expose SELECT-only policies to users.
--   * OAuth tokens live in a table with RLS enabled and NO policies, so only the
--     service role can read or write them. They are never reachable from the browser.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- helpers
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  display_name text,
  avatar_url text,
  timezone text not null default 'UTC',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create a profile automatically when a user signs up (Google or otherwise).
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, display_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture')
  )
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- channels
create table public.youtube_channels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  yt_channel_id text not null,
  title text not null,
  description text,
  custom_url text,
  thumbnail_url text,
  country text,
  uploads_playlist_id text,
  subscriber_count bigint,
  hidden_subscriber_count boolean not null default false,
  view_count bigint,
  video_count integer,
  granted_scopes text[] not null default '{}',
  analytics_authorized boolean not null default false,
  connection_status text not null default 'active'
    check (connection_status in ('active', 'revoked', 'error')),
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, yt_channel_id)
);
create index youtube_channels_user_idx on public.youtube_channels (user_id);
create trigger youtube_channels_updated_at before update on public.youtube_channels
  for each row execute function public.set_updated_at();

-- OAuth tokens: service-role only (RLS on, zero policies). Values are encrypted
-- by the Edge Function with an application key before being stored (Stage 2).
create table public.youtube_oauth_tokens (
  channel_id uuid primary key references public.youtube_channels (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  refresh_token_enc text not null,
  access_token_enc text,
  access_token_expires_at timestamptz,
  scopes text[] not null default '{}',
  updated_at timestamptz not null default now()
);
create trigger youtube_oauth_tokens_updated_at before update on public.youtube_oauth_tokens
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- videos
create table public.videos (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.youtube_channels (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  yt_video_id text not null,
  title text not null,
  description text,
  tags text[],
  published_at timestamptz,
  duration_seconds integer,
  video_type text not null default 'unknown'
    check (video_type in ('short', 'long', 'live', 'unknown')),
  thumbnail_url text,
  category_id text,
  default_language text,
  privacy_status text,
  view_count bigint,
  like_count bigint,
  comment_count bigint,
  creator_notes text,             -- creator-supplied description of the video's content
  stats_fetched_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (channel_id, yt_video_id)
);
create index videos_user_idx on public.videos (user_id);
create index videos_channel_published_idx on public.videos (channel_id, published_at desc);
create trigger videos_updated_at before update on public.videos
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- analytics
-- Daily public-statistics snapshots (Data API counters) used for growth history.
create table public.channel_stats_snapshots (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.youtube_channels (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  snapshot_date date not null,
  subscribers bigint,
  views bigint,
  videos integer,
  created_at timestamptz not null default now(),
  unique (channel_id, snapshot_date)
);
create index channel_stats_snapshots_user_idx on public.channel_stats_snapshots (user_id);

-- Stored YouTube Analytics API report results (channel- or video-level).
create table public.analytics_snapshots (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.youtube_channels (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  video_id uuid references public.videos (id) on delete cascade,
  period_start date not null,
  period_end date not null,
  dimension text not null default 'day',
  metrics jsonb not null,
  fetched_at timestamptz not null default now()
);
create index analytics_snapshots_user_idx on public.analytics_snapshots (user_id);
create index analytics_snapshots_lookup_idx
  on public.analytics_snapshots (channel_id, video_id, period_end desc);

create table public.traffic_source_reports (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.youtube_channels (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  video_id uuid references public.videos (id) on delete cascade,
  period_start date not null,
  period_end date not null,
  source_type text not null,
  views bigint not null default 0,
  watch_time_minutes numeric,
  fetched_at timestamptz not null default now()
);
create index traffic_source_reports_user_idx on public.traffic_source_reports (user_id);
create index traffic_source_reports_lookup_idx
  on public.traffic_source_reports (channel_id, video_id, period_end desc);

-- ---------------------------------------------------------------- intelligence
create table public.keyword_research (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  channel_id uuid references public.youtube_channels (id) on delete set null,
  video_id uuid references public.videos (id) on delete set null,
  seed text not null,
  results jsonb not null default '[]',
  -- Which numbers came from official APIs and which are platform estimates.
  data_provenance jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index keyword_research_user_idx on public.keyword_research (user_id, created_at desc);

create table public.video_assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  channel_id uuid not null references public.youtube_channels (id) on delete cascade,
  video_id uuid not null references public.videos (id) on delete cascade,
  assessment_type text not null,
  score numeric,
  severity text check (severity in ('info', 'low', 'medium', 'high')),
  findings jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index video_assessments_user_idx on public.video_assessments (user_id);
create index video_assessments_video_idx on public.video_assessments (video_id, created_at desc);

create table public.recommendations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  channel_id uuid not null references public.youtube_channels (id) on delete cascade,
  video_id uuid references public.videos (id) on delete set null,
  kind text not null,
  title text not null,
  rationale text not null,
  evidence jsonb not null default '{}',
  priority_score numeric,
  confidence numeric check (confidence between 0 and 1),
  effort text check (effort in ('low', 'medium', 'high')),
  status text not null default 'open'
    check (status in ('open', 'accepted', 'dismissed', 'done')),
  outcome jsonb,                  -- filled when later performance is compared
  evaluated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index recommendations_user_idx on public.recommendations (user_id, status, created_at desc);
create trigger recommendations_updated_at before update on public.recommendations
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- engagement
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  channel_id uuid references public.youtube_channels (id) on delete cascade,
  type text not null,
  severity text not null default 'info' check (severity in ('info', 'opportunity', 'warning')),
  title text not null,
  body text,
  data jsonb not null default '{}',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, read_at, created_at desc);

create table public.weekly_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  channel_id uuid not null references public.youtube_channels (id) on delete cascade,
  period_start date not null,
  period_end date not null,
  content jsonb not null,
  created_at timestamptz not null default now(),
  unique (channel_id, period_start)
);
create index weekly_reports_user_idx on public.weekly_reports (user_id, period_start desc);

create table public.assistant_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  channel_id uuid references public.youtube_channels (id) on delete set null,
  title text,
  created_at timestamptz not null default now()
);
create index assistant_conversations_user_idx on public.assistant_conversations (user_id, created_at desc);

create table public.assistant_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.assistant_conversations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  intent text,
  data_refs jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index assistant_messages_conv_idx on public.assistant_messages (conversation_id, created_at);

-- ================================================================= RLS
alter table public.profiles                enable row level security;
alter table public.youtube_channels        enable row level security;
alter table public.youtube_oauth_tokens    enable row level security;  -- no policies: service role only
alter table public.videos                  enable row level security;
alter table public.channel_stats_snapshots enable row level security;
alter table public.analytics_snapshots     enable row level security;
alter table public.traffic_source_reports  enable row level security;
alter table public.keyword_research        enable row level security;
alter table public.video_assessments       enable row level security;
alter table public.recommendations         enable row level security;
alter table public.notifications           enable row level security;
alter table public.weekly_reports          enable row level security;
alter table public.assistant_conversations enable row level security;
alter table public.assistant_messages      enable row level security;

-- Profiles: read and edit your own row only.
create policy "profiles_select_own" on public.profiles for select to authenticated
  using ((select auth.uid()) = id);
create policy "profiles_update_own" on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- Backend-written tables: owners may read; writes happen via the service role.
create policy "youtube_channels_select_own" on public.youtube_channels for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "videos_select_own" on public.videos for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "channel_stats_select_own" on public.channel_stats_snapshots for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "analytics_snapshots_select_own" on public.analytics_snapshots for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "traffic_reports_select_own" on public.traffic_source_reports for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "video_assessments_select_own" on public.video_assessments for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "weekly_reports_select_own" on public.weekly_reports for select to authenticated
  using ((select auth.uid()) = user_id);

-- Creators may add notes to their own videos (column grant below limits this to creator_notes).
create policy "videos_update_own" on public.videos for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Recommendations: read, and change status only.
create policy "recommendations_select_own" on public.recommendations for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "recommendations_update_own" on public.recommendations for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Notifications: read, mark as read, delete.
create policy "notifications_select_own" on public.notifications for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "notifications_update_own" on public.notifications for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "notifications_delete_own" on public.notifications for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Keyword research history: creators own their history.
create policy "keyword_research_select_own" on public.keyword_research for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "keyword_research_delete_own" on public.keyword_research for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Assistant: read and delete own conversations/messages; the assistant function writes them.
create policy "assistant_conversations_select_own" on public.assistant_conversations for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "assistant_conversations_delete_own" on public.assistant_conversations for delete to authenticated
  using ((select auth.uid()) = user_id);
create policy "assistant_messages_select_own" on public.assistant_messages for select to authenticated
  using ((select auth.uid()) = user_id);

-- ================================================================= Grants
-- Least privilege: strip default table rights from client roles, then grant only
-- what the policies above are meant to allow. RLS still applies on top.
revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.youtube_channels, public.videos,
  public.channel_stats_snapshots, public.analytics_snapshots, public.traffic_source_reports,
  public.keyword_research, public.video_assessments, public.recommendations,
  public.notifications, public.weekly_reports, public.assistant_conversations,
  public.assistant_messages
  to authenticated;
grant update (display_name, avatar_url, timezone) on public.profiles to authenticated;
grant update (creator_notes) on public.videos to authenticated;
grant update (status) on public.recommendations to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant delete on public.notifications, public.keyword_research,
  public.assistant_conversations to authenticated;
-- youtube_oauth_tokens: intentionally no grants for anon/authenticated.

-- Keep future tables closed by default as well.
alter default privileges in schema public revoke all on tables from anon, authenticated;
