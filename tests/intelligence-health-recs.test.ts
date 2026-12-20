import { describe, expect, it } from 'vitest';
import { cadenceFinding, channelWeeklyAnomaly, correlateCauses, metadataFinding, trafficShiftFindings, videoTrendFindings, type DayPoint } from '../supabase/functions/_shared/intelligence/health.ts';
import { evaluateVideoOutcome, kindEffectiveness } from '../supabase/functions/_shared/intelligence/learning.ts';
import { generateRecommendations, priorityOf } from '../supabase/functions/_shared/intelligence/recommendations.ts';
import { shiftDay } from '../supabase/functions/_shared/intelligence/series.ts';
import { analyzeVideo } from '../supabase/functions/_shared/intelligence/video-analysis.ts';

const END = '2026-12-18';
const days = (n: number, f: (i: number) => number): DayPoint[] => Array.from({ length: n }, (_, i) => ({ day: shiftDay(END, -(n - 1 - i)), views: f(i), minutes: f(i) * 2 }));
const noisy = (i: number) => 100 + ((i * 37) % 21) - 10;

describe('channel weekly anomaly', () => {
  it('stays quiet for normal fluctuation', () => expect(channelWeeklyAnomaly(days(120, noisy), END, 'views')).toBeNull());
  it('flags a sustained drop with numbers, significance and no invented cause', () => {
    const f = channelWeeklyAnomaly(days(120, (i) => (i >= 120 - 9 && i < 120 - 2 ? 40 : noisy(i))), END, 'views');
    expect(f?.code).toBe('channel_views_decline'); expect(f!.significance.z).toBeLessThan(-2);
    expect(f!.observed.join(' ')).toMatch(/typical week/); expect(f!.possibleCauses).toEqual([]);
  });
  it('ignores the most recent two (still-revised) days', () => {
    expect(channelWeeklyAnomaly(days(120, (i) => (i >= 118 ? 0 : noisy(i))), END, 'views')).toBeNull();
  });
  it('needs enough history and enough volume', () => {
    expect(channelWeeklyAnomaly(days(30, () => 5), END, 'views')).toBeNull();
    expect(channelWeeklyAnomaly(days(120, () => 2), END, 'views')).toBeNull();
  });
  it('reports increases as opportunities, not warnings', () => {
    expect(channelWeeklyAnomaly(days(120, (i) => (i >= 120 - 9 && i < 120 - 2 ? 300 : noisy(i))), END, 'views')?.severity).toBe('info');
  });
});

describe('video trend vs peers', () => {
  const mkSnaps = (b: number, a: number, start = 1000) => [{ date: shiftDay(END, -14), views: start }, { date: shiftDay(END, -7), views: start + b }, { date: END, views: start + b + a }];
  const peers = Array.from({ length: 8 }, (_, i) => ({ videoId: `p${i}`, title: `P${i}`, type: 'long', snaps: mkSnaps(100, 70 + i) }));   // peers all slow ~30% together
  it('does not flag a video that slows like everything else (natural decay)', () => {
    expect(videoTrendFindings([...peers, { videoId: 'v', title: 'V', type: 'long', snaps: mkSnaps(100, 72) }], END).findings).toEqual([]);
  });
  it('flags a video that slows far more than comparable ones', () => {
    const r = videoTrendFindings([...peers, { videoId: 'v', title: 'V', type: 'long', snaps: mkSnaps(100, 10) }], END);
    expect(r.findings.map((f) => f.code)).toEqual(['video_decline']); expect(r.findings[0].observed.join(' ')).toMatch(/decay is already accounted/);
  });
  it('refuses to judge without enough comparable videos', () => {
    const r = videoTrendFindings([{ videoId: 'v', title: 'V', type: 'long', snaps: mkSnaps(100, 5) }, peers[0], peers[1]], END);
    expect(r.findings).toEqual([]); expect(r.evaluated).toBe(0);
  });
});

describe('traffic shifts, cadence, correlation', () => {
  it('flags a big share change and attaches a hypothesis labelled as possible', () => {
    const f = trafficShiftFindings([{ source: 'YT_SEARCH', views: 200 }, { source: 'BROWSE', views: 800 }], [{ source: 'YT_SEARCH', views: 600 }, { source: 'BROWSE', views: 400 }], 'channel');
    const s = f.find((x) => String(x.metrics.source) === 'YT_SEARCH')!; expect(s.title).toMatch(/fell/); expect(s.possibleCauses[0]).toMatch(/may/);
  });
  it('ignores tiny samples', () => expect(trafficShiftFindings([{ source: 'A', views: 10 }], [{ source: 'B', views: 10 }], 'channel')).toEqual([]));
  it('detects an unusual upload gap only against the creator\'s own rhythm', () => {
    const weekly = Array.from({ length: 10 }, (_, i) => new Date(Date.UTC(2026, 8, 1 + i * 7)).toISOString());
    expect(cadenceFinding(weekly, new Date('2026-12-19T00:00:00Z'))?.code).toBe('upload_gap');
    expect(cadenceFinding(weekly, new Date('2026-11-10T00:00:00Z'))).toBeNull();
  });
  it('links a channel decline to a same-period source drop as a possible explanation only', () => {
    const decline = channelWeeklyAnomaly(days(120, (i) => (i >= 111 && i < 118 ? 40 : noisy(i))), END, 'views')!;
    const shift = trafficShiftFindings([{ source: 'YT_SEARCH', views: 100 }, { source: 'BROWSE', views: 900 }], [{ source: 'YT_SEARCH', views: 500 }, { source: 'BROWSE', views: 500 }], 'channel');
    const [d] = correlateCauses([decline, ...shift]); expect(d.possibleCauses.join(' ')).toMatch(/not confirmed/);
  });
});

describe('metadata finding', () => {
  it('only raises a finding for weak metadata', () => {
    expect(metadataFinding('v', analyzeVideo({ title: 'x', description: '' }))?.code).toBe('weak_metadata');
    expect(metadataFinding('v', analyzeVideo({ title: 'How to build a budget podcast studio', description: 'In this video I show how to build a budget podcast studio at home, with the microphones, panels and software I use to record every episode. Great for beginners.' }))).toBeNull();
  });
});

describe('learning loop', () => {
  const ACT = '2026-11-01';
  const mk = (before: number, after: number): { date: string; views: number }[] => [{ date: '2026-10-18', views: 0 }, { date: ACT, views: before }, { date: '2026-11-15', views: before + after }];
  it('waits until 14 days have passed', () => expect(evaluateVideoOutcome(mk(100, 100), ACT, [], '2026-11-05')).toEqual({ ready: false }));
  it('judges relative to comparable videos, not raw change', () => {
    const peers = Array.from({ length: 4 }, () => mk(100, 50));
    const r = evaluateVideoOutcome(mk(100, 100), ACT, peers, '2026-11-20'); expect(r.ready && r.outcome.verdict).toBe('improved');
    const flat = evaluateVideoOutcome(mk(100, 52), ACT, peers, '2026-11-20'); expect(flat.ready && flat.outcome.verdict).toBe('no_clear_change');
  });
  it('declines to measure when there was too little traffic', () => {
    const r = evaluateVideoOutcome(mk(5, 50), ACT, [], '2026-11-20'); expect(r.ready && r.outcome.verdict).toBe('not_measurable');
  });
  it('only nudges priorities after 5 measured outcomes and by at most 20%', () => {
    const few = kindEffectiveness(Array.from({ length: 4 }, () => ({ kind: 'k', verdict: 'improved' as const })));
    expect(few.k.factor).toBe(1);
    const good = kindEffectiveness(Array.from({ length: 20 }, () => ({ kind: 'k', verdict: 'improved' as const })));
    const bad = kindEffectiveness(Array.from({ length: 20 }, () => ({ kind: 'k', verdict: 'declined' as const })));
    expect(good.k.factor).toBeLessThanOrEqual(1.2); expect(bad.k.factor).toBeGreaterThanOrEqual(0.8); expect(good.k.factor).toBeGreaterThan(bad.k.factor);
  });
  it('ignores unmeasurable outcomes', () => expect(kindEffectiveness([{ kind: 'k', verdict: 'not_measurable' }])).toEqual({}));
});

describe('recommendation engine', () => {
  const videos = [
    { id: 'a', title: 'Popular but vague', type: 'long', views: 9000, metaScore: 30, suggestions: ['Write a fuller description.'] },
    { id: 'b', title: 'Obscure and vague', type: 'long', views: 50, metaScore: 30, suggestions: [] },
    { id: 'c', title: 'Healthy', type: 'long', views: 8000, metaScore: 90, suggestions: [] },
    { id: 'd', title: 'Mid', type: 'long', views: 3000, metaScore: 80, suggestions: [] },
  ];
  const recs = generateRecommendations({ videos, findings: [], uploadTimes: {}, keywords: [{ seed: 's', phrase: 'good phrase', score: 72, confidence: 0.8, researchedAt: '2026-12-01' }, { seed: 's', phrase: 'weak', score: 40, confidence: 0.9, researchedAt: '2026-12-01' }], effectiveness: {} });
  it('prioritises videos that already get traffic and skips ones too small to matter', () => {
    const keys = recs.map((r) => r.dedupeKey);
    expect(keys).toContain('fix_metadata:a'); expect(keys).not.toContain('fix_metadata:b'); expect(keys).not.toContain('fix_metadata:c');
  });
  it('only suggests keywords above the score and confidence bar', () => {
    const k = recs.filter((r) => r.kind === 'keyword_opportunity'); expect(k).toHaveLength(1); expect(k[0].title).toMatch(/good phrase/);
  });
  it('is sorted by priority, every recommendation carries evidence', () => {
    expect(recs.map((r) => r.priority)).toEqual([...recs.map((r) => r.priority)].sort((a, b) => b - a));
    expect(recs.every((r) => Object.keys(r.evidence).length > 0 && r.rationale.length > 0)).toBe(true);
  });
  it('priority rewards impact and confidence and penalises effort', () => {
    expect(priorityOf(0.8, 0.8, 'low')).toBeGreaterThan(priorityOf(0.8, 0.8, 'high')); expect(priorityOf(0.8, 0.9, 'low')).toBeGreaterThan(priorityOf(0.8, 0.5, 'low'));
  });
  it('applies the learned track record', () => {
    const boosted = generateRecommendations({ videos, findings: [], uploadTimes: {}, keywords: [], effectiveness: { fix_metadata: { n: 20, improved: 18, hitRate: 0.86, factor: 1.14 } } });
    expect(boosted.find((r) => r.dedupeKey === 'fix_metadata:a')!.priority).toBeGreaterThan(recs.find((r) => r.dedupeKey === 'fix_metadata:a')!.priority);
  });
});
