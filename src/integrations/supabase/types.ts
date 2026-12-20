// Hand-maintained types matching supabase/migrations. After running migrations you can
// replace this file with generated types:  npx supabase gen types typescript --linked
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Table<Row, Required extends keyof Row = never> = {
  Row: Row;
  Insert: Partial<Row> & Pick<Row, Required>;
  Update: Partial<Row>;
  Relationships: [];
};

export type VideoType = 'short' | 'long' | 'live' | 'unknown';

export type ProfileRow = {
  id: string; email: string | null; display_name: string | null; avatar_url: string | null;
  timezone: string; created_at: string; updated_at: string;
}
export type YoutubeChannelRow = {
  id: string; user_id: string; yt_channel_id: string; title: string; description: string | null;
  custom_url: string | null; thumbnail_url: string | null; country: string | null;
  uploads_playlist_id: string | null; subscriber_count: number | null;
  hidden_subscriber_count: boolean; view_count: number | null; video_count: number | null;
  granted_scopes: string[]; analytics_authorized: boolean;
  connection_status: 'active' | 'revoked' | 'error'; last_synced_at: string | null;
  created_at: string; updated_at: string;
}
export type VideoRow = {
  id: string; channel_id: string; user_id: string; yt_video_id: string; title: string;
  description: string | null; tags: string[] | null; published_at: string | null;
  duration_seconds: number | null; video_type: VideoType; thumbnail_url: string | null;
  category_id: string | null; default_language: string | null; privacy_status: string | null;
  view_count: number | null; like_count: number | null; comment_count: number | null;
  creator_notes: string | null; stats_fetched_at: string | null; created_at: string; updated_at: string;
}
export type ChannelStatsSnapshotRow = {
  id: string; channel_id: string; user_id: string; snapshot_date: string;
  subscribers: number | null; views: number | null; videos: number | null; created_at: string;
}
export type AnalyticsSnapshotRow = {
  id: string; channel_id: string; user_id: string; video_id: string | null;
  period_start: string; period_end: string; dimension: string; metrics: Json; window_days: number | null;
  video_key: string; fetched_at: string;
}
export type TrafficSourceReportRow = {
  id: string; channel_id: string; user_id: string; video_id: string | null;
  period_start: string; period_end: string; source_type: string; views: number;
  watch_time_minutes: number | null; window_days: number | null; video_key: string; fetched_at: string;
}
export type KeywordResearchRow = {
  id: string; user_id: string; channel_id: string | null; video_id: string | null; seed: string;
  results: Json; data_provenance: Json; seed_norm: string | null; created_at: string;
}
export type VideoAssessmentRow = {
  id: string; user_id: string; channel_id: string; video_id: string; assessment_type: string;
  score: number | null; severity: 'info' | 'low' | 'medium' | 'high' | null; findings: Json; created_at: string;
}
export type RecommendationRow = {
  id: string; user_id: string; channel_id: string; video_id: string | null; kind: string;
  title: string; rationale: string; evidence: Json; priority_score: number | null;
  confidence: number | null; effort: 'low' | 'medium' | 'high' | null;
  status: 'open' | 'accepted' | 'dismissed' | 'done'; outcome: Json | null;
  evaluated_at: string | null; dedupe_key: string | null; acted_at: string | null; created_at: string; updated_at: string;
}
export type ChannelInsightRow = {
  id: string; channel_id: string; user_id: string; kind: string; payload: Json; computed_at: string;
};
export type VideoStatsSnapshotRow = {
  id: string; video_id: string; channel_id: string; user_id: string; snapshot_date: string;
  view_count: number | null; like_count: number | null; comment_count: number | null; created_at: string;
};
export type NotificationRow = {
  id: string; user_id: string; channel_id: string | null; type: string;
  severity: 'info' | 'opportunity' | 'warning'; title: string; body: string | null;
  data: Json; read_at: string | null; dedupe_key: string | null; created_at: string;
}
export type WeeklyReportRow = {
  id: string; user_id: string; channel_id: string; period_start: string; period_end: string;
  content: Json; created_at: string;
}
export type AssistantConversationRow = {
  id: string; user_id: string; channel_id: string | null; title: string | null; created_at: string;
}
export type AssistantMessageRow = {
  id: string; conversation_id: string; user_id: string; role: 'user' | 'assistant';
  content: string; intent: string | null; data_refs: Json; created_at: string;
}

export interface Database {
  public: {
    Tables: {
      profiles: Table<ProfileRow, 'id'>;
      youtube_channels: Table<YoutubeChannelRow, 'user_id' | 'yt_channel_id' | 'title'>;
      videos: Table<VideoRow, 'channel_id' | 'user_id' | 'yt_video_id' | 'title'>;
      channel_stats_snapshots: Table<ChannelStatsSnapshotRow, 'channel_id' | 'user_id' | 'snapshot_date'>;
      analytics_snapshots: Table<AnalyticsSnapshotRow, 'channel_id' | 'user_id' | 'period_start' | 'period_end' | 'metrics'>;
      traffic_source_reports: Table<TrafficSourceReportRow, 'channel_id' | 'user_id' | 'period_start' | 'period_end' | 'source_type'>;
      keyword_research: Table<KeywordResearchRow, 'user_id' | 'seed'>;
      video_assessments: Table<VideoAssessmentRow, 'user_id' | 'channel_id' | 'video_id' | 'assessment_type'>;
      recommendations: Table<RecommendationRow, 'user_id' | 'channel_id' | 'kind' | 'title' | 'rationale'>;
      channel_insights: Table<ChannelInsightRow, 'channel_id' | 'user_id' | 'kind' | 'payload'>;
      video_stats_snapshots: Table<VideoStatsSnapshotRow, 'video_id' | 'channel_id' | 'user_id' | 'snapshot_date'>;
      notifications: Table<NotificationRow, 'user_id' | 'type' | 'title'>;
      weekly_reports: Table<WeeklyReportRow, 'user_id' | 'channel_id' | 'period_start' | 'period_end' | 'content'>;
      assistant_conversations: Table<AssistantConversationRow, 'user_id'>;
      assistant_messages: Table<AssistantMessageRow, 'conversation_id' | 'user_id' | 'role' | 'content'>;
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
