// Central decision engine: combines every module's output into prioritised, evidence-backed recommendations.
import { clamp, median } from './text.ts';
import type { Finding } from './health.ts';
import type { UploadTimeResult } from './upload-time.ts';
import type { KindEffect } from './learning.ts';

export type Effort = 'low' | 'medium' | 'high';
export interface Rec {
  dedupeKey: string; kind: string; videoId: string | null; title: string; rationale: string;
  evidence: Record<string, unknown>; impact: number; confidence: number; effort: Effort; priority: number;
}
export interface RecVideo { id: string; title: string; type: string; views: number; metaScore: number | null; suggestions: string[] }
export interface RecKeyword { seed: string; phrase: string; score: number; confidence: number; researchedAt: string }
export interface RecInput {
  videos: RecVideo[]; findings: Finding[]; uploadTimes: Record<string, UploadTimeResult | undefined>; keywords: RecKeyword[];
  effectiveness: Record<string, KindEffect>;
}

export const EFFORT_FACTOR: Record<Effort, number> = { low: 1, medium: 1.5, high: 2 };
/** priority = 100 x impact x confidence / effort, then nudged (+/-20% at most) by this creator's measured track record for that kind. */
export function priorityOf(impact: number, confidence: number, effort: Effort, factor = 1): number {
  return Math.round(clamp(100 * impact * confidence / EFFORT_FACTOR[effort] * factor, 0, 100));
}

export function generateRecommendations(input: RecInput): Rec[] {
  const out: Rec[] = [];
  const eff = (k: string) => input.effectiveness[k]?.factor ?? 1;
  const push = (r: Omit<Rec, 'priority'>) => out.push({ ...r, impact: Number(r.impact.toFixed(2)), confidence: Number(r.confidence.toFixed(2)), priority: priorityOf(r.impact, r.confidence, r.effort, eff(r.kind)) });
  const byId = new Map(input.videos.map((v) => [v.id, v]));
  const sortedViews = input.videos.map((v) => v.views).sort((a, b) => a - b);
  const p75 = sortedViews[Math.floor(sortedViews.length * 0.75)] || 1; const med = median(sortedViews);

  // 1. Videos that already get attention but have weak metadata: cheap to fix, most to gain.
  for (const v of input.videos) {
    if (v.metaScore === null || v.metaScore >= 65 || v.views < med * 0.5) continue;
    push({
      dedupeKey: `fix_metadata:${v.id}`, kind: 'fix_metadata', videoId: v.id, title: `Improve the title and description of "${v.title}"`,
      rationale: `This video already has ${v.views.toLocaleString('en')} views but scores ${v.metaScore}/100 on metadata quality. ${v.suggestions[0] ?? ''}`.trim(),
      evidence: { metadataScore: v.metaScore, views: v.views, channelMedianViews: Math.round(med), suggestions: v.suggestions.slice(0, 4) },
      impact: clamp(0.3 + 0.5 * Math.min(1, v.views / p75) + 0.2 * (1 - v.metaScore / 100)), confidence: v.metaScore < 40 ? 0.7 : 0.55, effort: 'low',
    });
  }
  // 2. Findings from the health checker.
  for (const f of input.findings) {
    const v = f.videoId ? byId.get(f.videoId) : undefined;
    if (f.code === 'video_decline' && v) push({ dedupeKey: `investigate_decline:${v.id}`, kind: 'investigate_decline', videoId: v.id, title: `Investigate why "${v.title}" is slowing`, rationale: f.observed.join(' '), evidence: { finding: f.code, metrics: f.metrics, significance: f.significance }, impact: f.severity === 'high' ? 0.8 : 0.6, confidence: f.confidence, effort: 'medium' });
    else if (f.code === 'video_surge' && v) push({ dedupeKey: `follow_up:${v.id}`, kind: 'follow_up', videoId: v.id, title: `Consider a follow-up to "${v.title}"`, rationale: `${f.observed[0]} Interest in this topic is rising, which may make a related video worthwhile.`, evidence: { finding: f.code, metrics: f.metrics }, impact: 0.65, confidence: Math.min(f.confidence, 0.6), effort: 'high' });
    else if (/^channel_.*_decline$/.test(f.code)) push({ dedupeKey: `investigate_channel:${f.code}`, kind: 'investigate_channel', videoId: null, title: f.title, rationale: f.observed[0], evidence: { metrics: f.metrics, possibleCauses: f.possibleCauses }, impact: 0.8, confidence: f.confidence, effort: 'medium' });
    else if (f.code === 'upload_gap') push({ dedupeKey: 'resume_cadence', kind: 'resume_cadence', videoId: null, title: 'Get back to your usual upload rhythm', rationale: f.observed[0], evidence: { metrics: f.metrics }, impact: 0.5, confidence: f.confidence, effort: 'medium' });
    else if (f.code === 'traffic_shift' && f.scope === 'channel') push({ dedupeKey: `investigate_traffic:${String(f.metrics.source)}`, kind: 'investigate_traffic', videoId: null, title: f.title, rationale: f.observed[0], evidence: { metrics: f.metrics, possibleCauses: f.possibleCauses }, impact: 0.5, confidence: f.confidence, effort: 'low' });
  }
  // 3. Publishing window: modest impact by design, because timing is a weak lever.
  for (const [type, r] of Object.entries(input.uploadTimes)) {
    const w = r?.windows[0]; if (!r || !w || (r.confidence !== 'medium' && r.confidence !== 'high')) continue;
    push({ dedupeKey: `publish_window:${type}`, kind: 'publish_window', videoId: null, title: `Try publishing ${type === 'short' ? 'Shorts' : 'long-form videos'} on ${w.label}`, rationale: `${w.why} This describes your past results and is not a guarantee.`, evidence: { window: w, sampleSize: r.sampleSize }, impact: 0.35, confidence: r.confidence === 'high' ? 0.8 : 0.6, effort: 'low' });
  }
  // 4. Keyword opportunities from the latest research.
  for (const k of [...input.keywords].filter((x) => x.score >= 60 && x.confidence >= 0.5).sort((a, b) => b.score - a.score).slice(0, 3)) {
    push({ dedupeKey: `keyword:${k.phrase}`, kind: 'keyword_opportunity', videoId: null, title: `Explore "${k.phrase}" as a topic`, rationale: `Opportunity score ${k.score}/100 from your research on "${k.seed}" (relevant to your seed, with manageable competition by our estimate).`, evidence: { phrase: k.phrase, score: k.score, researchedAt: k.researchedAt }, impact: clamp(k.score / 100 * 0.8), confidence: k.confidence, effort: 'medium' });
  }
  return out.sort((a, b) => b.priority - a.priority);
}
