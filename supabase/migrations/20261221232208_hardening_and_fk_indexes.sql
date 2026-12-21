-- The sign-up trigger runs automatically; it must not be callable through the public API (/rest/v1/rpc).
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Covering indexes for foreign keys (speeds up cascading deletes: removing a video, channel or account).
create index if not exists analytics_snapshots_video_idx on public.analytics_snapshots (video_id);
create index if not exists assistant_conversations_channel_idx on public.assistant_conversations (channel_id);
create index if not exists assistant_messages_user_idx on public.assistant_messages (user_id);
create index if not exists keyword_research_channel_idx on public.keyword_research (channel_id);
create index if not exists keyword_research_video_idx on public.keyword_research (video_id);
create index if not exists notifications_channel_idx on public.notifications (channel_id);
create index if not exists recommendations_video_idx on public.recommendations (video_id);
create index if not exists traffic_source_reports_video_idx on public.traffic_source_reports (video_id);
create index if not exists video_assessments_channel_idx on public.video_assessments (channel_id);
create index if not exists youtube_oauth_tokens_user_idx on public.youtube_oauth_tokens (user_id);
