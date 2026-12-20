// Orchestrates every intelligence module for one channel using only data already stored in Postgres (no API quota).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { HttpError } from './http.ts';
import { analyzeVideo } from './intelligence/video-analysis.ts';
import { analyzeUploadTimes, weekdayAudience } from './intelligence/upload-time.ts';
import { cadenceFinding, channelWeeklyAnomaly, correlateCauses, metadataFinding, trafficShiftFindings, videoTrendFindings, type DayPoint, type Finding } from './intelligence/health.ts';
import { evaluateVideoOutcome, kindEffectiveness, type Verdict } from './intelligence/learning.ts';
import { generateRecommendations, type RecKeyword } from './intelligence/recommendations.ts';
import { shiftDay, type Snap } from './intelligence/series.ts';
import { storeMetadataAssessment } from './assessments.ts';
import { noticesFromRun } from './intelligence/notifications.ts';
import { sendNotices } from './notify.ts';

const MAX_VIDEOS = 1000; const TREND_VIDEOS = 300;

export interface RunSummary { videosAnalyzed: number; findings: number; recommendations: number; outcomesEvaluated: number; skipped: string[] }

export async function runIntelligence(admin: SupabaseClient, channelId: string, userId: string): Promise<RunSummary> {
  const now = new Date(); const skipped: string[] = [];
  const { data: channel } = await admin.from('youtube_channels').select('id').eq('id', channelId).eq('user_id', userId).maybeSingle();
  if (!channel) throw new HttpError(404, 'Channel not found');
  const { data: profile } = await admin.from('profiles').select('timezone').eq('id', userId).maybeSingle();
  const tz = profile?.timezone ?? 'UTC';

  const { data: videoRows } = await admin.from('videos').select('id, title, description, tags, creator_notes, published_at, video_type, view_count')
    .eq('channel_id', channelId).order('published_at', { ascending: false }).limit(MAX_VIDEOS);
  const videos = videoRows ?? [];
  if (videos.length === 0) throw new HttpError(409, 'Sync your channel first: there are no videos to analyse yet.');

  // 1. Metadata analysis for every video.
  const { data: prior } = await admin.from('video_assessments').select('video_id, score, created_at').eq('channel_id', channelId).eq('assessment_type', 'metadata').order('created_at', { ascending: false }).limit(5000);
  const lastBy = new Map<string, { score: number; created_at: string }>();
  for (const a of prior ?? []) if (!lastBy.has(a.video_id)) lastBy.set(a.video_id, a);
  const analyses = new Map(videos.map((v) => [v.id, analyzeVideo({ title: v.title, description: v.description, tags: v.tags, creatorNotes: v.creator_notes })]));
  for (const v of videos) { const l = lastBy.get(v.id); await storeMetadataAssessment(admin, userId, channelId, v.id, analyses.get(v.id)!, l?.score, l?.created_at); }

  // 2. Upload-time windows (per format) plus weekday audience activity from analytics.
  const { data: dailySnap } = await admin.from('analytics_snapshots').select('metrics, period_end').eq('channel_id', channelId).eq('dimension', 'day').is('video_id', null).order('fetched_at', { ascending: false }).limit(1);
  const dayRows: DayPoint[] = ((dailySnap?.[0]?.metrics as { rows?: Record<string, number | string>[] } | undefined)?.rows ?? [])
    .map((r) => ({ day: String(r.day), views: Number(r.views ?? 0), minutes: Number(r.estimatedMinutesWatched ?? 0) })).sort((a, b) => a.day.localeCompare(b.day));
  const uploadTimes: Record<string, ReturnType<typeof analyzeUploadTimes>> = {};
  for (const type of ['long', 'short']) {
    const r = analyzeUploadTimes(videos.filter((v) => v.published_at).map((v) => ({ publishedAt: v.published_at!, views: v.view_count ?? 0, type: v.video_type })), type, tz, now);
    uploadTimes[type] = r;
    await admin.from('channel_insights').upsert({ channel_id: channelId, user_id: userId, kind: `upload_time:${type}`, payload: { ...r, weekdayAudience: dayRows.length ? weekdayAudience(dayRows) : null, timeZone: tz }, computed_at: now.toISOString() }, { onConflict: 'channel_id,kind' });
  }

  // 3. Health: channel anomalies, traffic shifts, cadence, video trends.
  let findings: Finding[] = [];
  const periodEnd = dailySnap?.[0]?.period_end as string | undefined;
  if (dayRows.length && periodEnd) {
    for (const m of ['views', 'minutes'] as const) { const f = channelWeeklyAnomaly(dayRows, periodEnd, m); if (f) findings.push(f); }
  } else skipped.push('Channel anomaly checks need analytics data. Open the Analytics page first.');

  const { data: traffic } = await admin.from('traffic_source_reports').select('source_type, views, period_start, period_end').eq('channel_id', channelId).eq('window_days', 28).is('video_id', null).order('period_end', { ascending: false }).limit(400);
  if (traffic?.length) {
    const end = traffic[0].period_end; const cur = traffic.filter((t) => t.period_end === end);
    const prevEnd = shiftDay(cur[0].period_start, -1); const prev = traffic.filter((t) => t.period_end === prevEnd);
    findings.push(...trafficShiftFindings(cur.map((t) => ({ source: t.source_type, views: Number(t.views) })), prev.map((t) => ({ source: t.source_type, views: Number(t.views) })), 'channel'));
  }
  const gap = cadenceFinding(videos.filter((v) => v.published_at).map((v) => v.published_at!), now); if (gap) findings.push(gap);

  const recent = videos.slice(0, TREND_VIDEOS); const recentIds = new Set(recent.map((v) => v.id));
  const since = shiftDay(now.toISOString(), -28);
  const snapsBy = new Map<string, Snap[]>(); let latest = '';
  for (let page = 0; page < 40; page++) {
    const { data } = await admin.from('video_stats_snapshots').select('video_id, snapshot_date, view_count').eq('channel_id', channelId).gte('snapshot_date', since).order('snapshot_date').range(page * 1000, page * 1000 + 999);
    for (const s of data ?? []) { if (!recentIds.has(s.video_id) || s.view_count === null) continue; const a = snapsBy.get(s.video_id) ?? []; a.push({ date: s.snapshot_date, views: Number(s.view_count) }); snapsBy.set(s.video_id, a); if (s.snapshot_date > latest) latest = s.snapshot_date; }
    if ((data?.length ?? 0) < 1000) break;
  }
  const series = recent.filter((v) => snapsBy.has(v.id)).map((v) => ({ videoId: v.id, title: v.title, type: v.video_type, snaps: snapsBy.get(v.id)! }));
  if (latest) { const t = videoTrendFindings(series, latest); findings.push(...t.findings); if (t.evaluated === 0) skipped.push('Video trend checks need about 3 weeks of stored view history and at least 5 comparable videos.'); }
  else skipped.push('Video trend checks start once the channel has been synced on several different days.');

  const weak = videos.map((v) => ({ v, a: analyses.get(v.id)! })).filter((x) => x.a.score < 55).sort((x, y) => x.a.score - y.a.score).slice(0, 20);
  for (const { v, a } of weak) { const f = metadataFinding(v.id, a); if (f) findings.push(f); }
  findings = correlateCauses(findings);

  const channelLevel = findings.filter((f) => f.scope === 'channel'); const videoLevel = findings.filter((f) => f.scope === 'video' && f.code !== 'weak_metadata');
  await admin.from('channel_insights').upsert({ channel_id: channelId, user_id: userId, kind: 'health', payload: { findings: channelLevel, skipped, weakMetadataVideos: weak.length, videosAnalyzed: videos.length }, computed_at: now.toISOString() }, { onConflict: 'channel_id,kind' });
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const { data: recentPerf } = await admin.from('video_assessments').select('video_id, findings').eq('channel_id', channelId).eq('assessment_type', 'performance').gte('created_at', weekAgo).limit(2000);
  const seen = new Set((recentPerf ?? []).map((r) => `${r.video_id}:${(r.findings as { code?: string }).code}`));
  const fresh = videoLevel.filter((f) => !seen.has(`${f.videoId}:${f.code}`));
  if (fresh.length) await admin.from('video_assessments').insert(fresh.map((f) => ({ user_id: userId, channel_id: channelId, video_id: f.videoId!, assessment_type: 'performance', score: null, severity: f.severity, findings: f })));

  // 4. Learning loop: measure outcomes of recommendations the creator acted on.
  let evaluated = 0;
  const { data: pending } = await admin.from('recommendations').select('id, kind, video_id, acted_at').eq('channel_id', channelId).in('status', ['accepted', 'done']).is('evaluated_at', null).not('acted_at', 'is', null);
  for (const p of pending ?? []) {
    if (!['fix_metadata', 'investigate_decline'].includes(p.kind) || !p.video_id) {
      await admin.from('recommendations').update({ outcome: { verdict: 'not_measurable', note: 'This kind of change cannot be measured from view counts alone.' }, evaluated_at: now.toISOString() }).eq('id', p.id); evaluated++; continue;
    }
    const type = videos.find((v) => v.id === p.video_id)?.video_type;
    const own = (await admin.from('video_stats_snapshots').select('snapshot_date, view_count').eq('video_id', p.video_id).order('snapshot_date')).data ?? [];
    const peers = series.filter((s) => s.type === type && s.videoId !== p.video_id).map((s) => s.snaps);
    const r = evaluateVideoOutcome(own.filter((s) => s.view_count !== null).map((s) => ({ date: s.snapshot_date, views: Number(s.view_count) })), p.acted_at!, peers, now.toISOString().slice(0, 10));
    if (r.ready) { await admin.from('recommendations').update({ outcome: r.outcome, evaluated_at: now.toISOString() }).eq('id', p.id); evaluated++; }
  }
  const { data: done } = await admin.from('recommendations').select('kind, outcome').eq('channel_id', channelId).not('outcome', 'is', null);
  const effectiveness = kindEffectiveness((done ?? []).map((d) => ({ kind: d.kind, verdict: (d.outcome as { verdict: Verdict }).verdict })));

  // 5. Recommendations: merge into existing rows by dedupe key; never overwrite a creator's decision.
  const { data: kw } = await admin.from('keyword_research').select('seed, results, created_at').eq('user_id', userId).gte('created_at', new Date(now.getTime() - 60 * 86_400_000).toISOString()).order('created_at', { ascending: false }).limit(3);
  const keywords: RecKeyword[] = (kw ?? []).flatMap((r) => ((r.results as { phrase: string; score: number; confidence: number }[]) ?? []).slice(0, 5).map((c) => ({ seed: r.seed, phrase: c.phrase, score: c.score, confidence: c.confidence, researchedAt: r.created_at })));
  const recs = generateRecommendations({
    videos: videos.map((v) => ({ id: v.id, title: v.title, type: v.video_type, views: v.view_count ?? 0, metaScore: analyses.get(v.id)!.score, suggestions: analyses.get(v.id)!.suggestions })),
    findings, uploadTimes, keywords, effectiveness,
  });
  const { data: existing } = await admin.from('recommendations').select('id, dedupe_key, status').eq('channel_id', channelId).not('dedupe_key', 'is', null);
  const byKey = new Map((existing ?? []).map((e) => [e.dedupe_key as string, e]));
  const newRecs: { dedupeKey: string; title: string; priority: number; videoId: string | null }[] = [];
  for (const r of recs) {
    const row = { kind: r.kind, video_id: r.videoId, title: r.title, rationale: r.rationale, evidence: { ...r.evidence, impact: r.impact, effortFactorApplied: r.effort }, priority_score: r.priority, confidence: r.confidence, effort: r.effort };
    const ex = byKey.get(r.dedupeKey);
    if (!ex) { await admin.from('recommendations').insert({ ...row, user_id: userId, channel_id: channelId, dedupe_key: r.dedupeKey, status: 'open' }); newRecs.push({ dedupeKey: r.dedupeKey, title: r.title, priority: r.priority, videoId: r.videoId }); }
    else if (ex.status === 'open') await admin.from('recommendations').update(row).eq('id', ex.id);
  }
  const live = new Set(recs.map((r) => r.dedupeKey));
  const stale = (existing ?? []).filter((e) => e.status === 'open' && !live.has(e.dedupe_key as string)).map((e) => e.id);
  if (stale.length) await admin.from('recommendations').delete().in('id', stale);

  await sendNotices(admin, userId, channelId, noticesFromRun({ findings, newRecs, videoTitles: new Map(videos.map((v) => [v.id, v.title])), now }));

  return { videosAnalyzed: videos.length, findings: findings.length, recommendations: recs.length, outcomesEvaluated: evaluated, skipped };
}
