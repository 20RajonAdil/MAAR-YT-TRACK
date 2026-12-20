// Shapes of what the Edge Functions store (mirrors supabase/functions/_shared/intelligence/*).
export type Severity = 'info' | 'low' | 'medium' | 'high';
export type Confidence = 'high' | 'medium' | 'low' | 'insufficient';

export interface Finding {
  code: string; scope: 'channel' | 'video'; videoId?: string; severity: Severity; title: string;
  observed: string[]; possibleCauses: string[]; investigate: string[];
  metrics: Record<string, number | string | null>; significance: { method: string; z: number | null }; confidence: number;
}
export interface Check { id: string; label: string; status: 'pass' | 'warn' | 'fail' | 'skipped'; points: number; max: number; detail: string }
export interface VideoAnalysis {
  score: number; topics: { phrase: string; score: number }[]; intent: { label: string; kind: string; signals: string[] };
  relevance: { titleToDescriptionSimilarity: number | null; titleCoverageInDescription: number | null };
  missingPhrases: string[]; checks: Check[]; suggestions: string[]; dataUsed: { description: boolean; tags: boolean; creatorNotes: boolean };
}
export interface KeywordCandidate {
  phrase: string; score: number; confidence: number;
  components: { relevance: number; demand: number; competition: number; fit: number };
  evidence: { videosUsing: number; sampleSize: number; titleShare: number; medianViewsPerDay: number; recentShare: number; medianChannelSubs: number | null; ownVideosMatched: number; ownViewsVsChannelMedian: number | null; examples: { title: string; views: number }[] };
}
export interface Provenance { api: string[]; estimate: string[]; notAvailable: string[]; sampleSize?: number; totalResultsApprox?: number | null; note?: string | null; quotaUnitsUsed?: number }
export interface Stat { key: string; label: string; n: number; meanPerformance: number; shrunk: number; z: number; confidence: Confidence }
export interface UploadWindow { weekday: string; block: string; label: string; n: number; meanPerformance: number; confidence: Confidence; why: string }
export interface UploadTimeResult {
  type: string; sampleSize: number; confidence: Confidence; windows: UploadWindow[]; weekdays: Stat[]; blocks: Stat[]; message: string; disclaimer: string;
  weekdayAudience?: { weekday: string; share: number }[] | null; timeZone?: string;
}
export interface HealthPayload { findings: Finding[]; skipped: string[]; weakMetadataVideos: number; videosAnalyzed: number }
export interface Outcome { verdict: 'improved' | 'no_clear_change' | 'declined' | 'not_measurable'; beforeViews?: number | null; afterViews?: number | null; relativeChange?: number | null; peerMedianChange?: number | null; peers?: number; note: string }
