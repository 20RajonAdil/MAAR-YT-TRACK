import { describe, expect, it } from 'vitest';
import { answer, parseQuestion, resolveVideo, type AssistantContext, type VideoLite } from '../supabase/functions/_shared/intelligence/assistant.ts';
import { buildWeeklyReport, weekRange } from '../supabase/functions/_shared/intelligence/report.ts';
import { noticesFromRun, weekBucket, MAX_NOTICES_PER_RUN } from '../supabase/functions/_shared/intelligence/notifications.ts';
import { shiftDay } from '../supabase/functions/_shared/intelligence/series.ts';

const videos: VideoLite[] = [
  { id: 'a', title: 'Budget Podcast Studio Setup Tour', type: 'long', views: 9000, publishedAt: '2026-12-10T10:00:00Z' },
  { id: 'b', title: 'Best Podcast Microphone for Beginners', type: 'long', views: 5000, publishedAt: '2026-11-01T10:00:00Z' },
  { id: 'c', title: 'Cable management hacks', type: 'short', views: 300, publishedAt: '2026-06-01T10:00:00Z' },
];
const END = '2026-12-18';
const rows = Array.from({ length: 70 }, (_, i) => ({ day: shiftDay(END, -(69 - i)), views: i >= 42 ? 50 : 100, minutes: 120, subsGained: 3, subsLost: 1 }));
const base: AssistantContext = {
  channel: { title: 'Test', subscribers: 12000, subscribersHidden: false, totalViews: 1e6, videoCount: 3, lastSyncedAt: '2026-12-18T10:00:00Z', analyticsAuthorized: true },
  videos, daily: { rows, end: END, fetchedAt: '2026-12-19T08:00:00Z' }, traffic: null, topVideos: null, health: null, recs: [], upload: {}, keywords: null, video: null,
};
const ask = (q: string, ctx: Partial<AssistantContext> = {}, last: string | null = null) => {
  const p = parseQuestion(q); const ref = resolveVideo(q, videos, last); return { p, ref, r: answer(p, { ...base, ...ctx }, ref) };
};

describe('intent recognition', () => {
  it.each([
    ['Which video is performing best?', 'best_video'], ['what is my worst video', 'worst_video'], ['Why did my views drop last month?', 'change'],
    ['Where do my viewers come from?', 'traffic'], ['What keyword opportunities exist?', 'keywords'], ['When should I upload?', 'upload_time'],
    ['What should I improve next?', 'improvements'], ['How can I improve the title of my latest video?', 'video_improve'], ['How many subscribers do I have?', 'subscribers'],
    ['hello', 'capabilities'], ['Who won the football?', 'unknown'],
  ])('%s -> %s', (q, intent) => expect(parseQuestion(q).intent).toBe(intent));
  it('reads the period and direction', () => {
    expect(parseQuestion('why did views drop in the last 7 days').days).toBe(7);
    expect(parseQuestion('why did views drop').direction).toBe('down');
  });
});

describe('video resolution', () => {
  it('matches a title, a quoted title, the latest video and "it"', () => {
    expect(resolveVideo('why did the budget podcast studio setup tour slow down', videos, null)).toMatchObject({ kind: 'found', video: { id: 'a' } });
    expect(resolveVideo('how is "Cable management hacks" doing', videos, null)).toMatchObject({ kind: 'found', video: { id: 'c' } });
    expect(resolveVideo('what about my latest video', videos, null)).toMatchObject({ kind: 'found', video: { id: 'a' } });
    expect(resolveVideo('and why is it down', videos, 'b')).toMatchObject({ kind: 'found', video: { id: 'b' } });
  });
  it('asks when the match is ambiguous and says none when nothing matches', () => {
    expect(resolveVideo('podcast', videos, null).kind).not.toBe('found');
    expect(resolveVideo('tell me about quantum physics', videos, null).kind).toBe('none');
  });
});

describe('answers are grounded in data, or admit the gap', () => {
  it('reports channel changes with real numbers and no invented causes', () => {
    const { r } = ask('Why did my views drop?');
    expect(r.text).toMatch(/Views: 1,400 vs 2,800|Views: 1,400/); expect(r.text).toMatch(/cannot see why/); expect(r.sources[0]).toMatch(/Analytics/);
  });
  it('refuses to confirm a drop the data does not show', () => {
    const up = rows.map((x, i) => ({ ...x, views: i >= 42 ? 200 : 100 }));
    expect(ask('why did my views drop', { daily: { rows: up, end: END, fetchedAt: base.daily!.fetchedAt } }).r.text).toMatch(/actually \*\*up\*\*/);
  });
  it('separates possible causes from observations', () => {
    const f = { code: 'channel_views_decline', scope: 'channel', severity: 'medium', title: 'Channel views are unusually low', observed: ['Views fell.'], possibleCauses: ['Search share may have fallen.'], investigate: [], metrics: {}, significance: { method: 'x', z: -2.5 }, confidence: 0.6 } as never;
    expect(ask('why did my views drop', { health: { findings: [f], computedAt: '2026-12-19T00:00:00Z' } }).r.text).toMatch(/Possible \(not confirmed\)/);
  });
  it('says what is missing instead of guessing', () => {
    expect(ask('why did my views drop', { daily: null }).r.grounded).toBe(false);
    expect(ask('what keyword opportunities exist').r.text).toMatch(/haven't researched any keywords/);
    expect(ask('where do my viewers come from').r.text).toMatch(/don't have traffic-source data/);
    expect(ask('what should I improve next').r.grounded).toBe(false);
  });
  it('answers a video question from stored counters, and admits thin history', () => {
    const video = { id: 'a', title: videos[0].title, type: 'long', views: 9000, likes: 400, comments: 20, publishedAt: videos[0].publishedAt, gain7: 120, prev7: 300, snapshotDays: 14, analysis: null, findings: [] };
    expect(ask('why did the budget podcast studio setup tour slow down', { video }).r.text).toMatch(/120 views in the last 7 days.*300/);
    expect(ask('why did the budget podcast studio setup tour slow down', { video: { ...video, gain7: null, prev7: null, snapshotDays: 2 } }).r.text).toMatch(/only have view counters for 2 day/);
  });
  it('lists keywords only from stored research', () => {
    const top = [{ phrase: 'podcast studio', score: 72, confidence: 0.8 }] as never;
    expect(ask('keyword opportunities', { keywords: { seed: 'podcast', createdAt: '2026-12-01T00:00:00Z', top } }).r.text).toMatch(/podcast studio.*72/);
  });
  it('explains upload windows with their confidence and a no-guarantee note', () => {
    const upload = { long: { type: 'long', sampleSize: 40, confidence: 'medium', windows: [{ label: 'Thursday, Evening', n: 6, confidence: 'medium' }], message: '', weekdays: [], blocks: [], disclaimer: '' } } as never;
    expect(ask('when should I upload', { upload }).r.text).toMatch(/Thursday, Evening.*medium.*does not guarantee/s);
  });
  it('asks which video when the question is ambiguous or unnamed', () => {
    expect(ask('how can I improve the title').r.text).toMatch(/Which video/);
  });
  it('does not answer unrelated questions', () => expect(ask('who won the football').r.text).toMatch(/won't guess/));
});

describe('weekly report', () => {
  const week = weekRange(new Date('2026-12-21T09:00:00Z'));
  it('covers the last full Monday-Sunday', () => expect(week).toEqual({ start: '2026-12-14', end: '2026-12-20' }));
  const daily = Array.from({ length: 21 }, (_, i) => ({ day: shiftDay('2026-12-20', -(20 - i)), views: i >= 14 ? 200 : 100, minutes: 600, subsGained: 5, subsLost: 1 }));
  it('summarises the week against the previous one and flags missing sections', () => {
    const r = buildWeeklyReport({ periodStart: week.start, periodEnd: week.end, daily, stats: [{ date: '2026-12-13', subscribers: 1000 }, { date: '2026-12-20', subscribers: 1030 }], videos: [{ id: 'a', title: 'New one', type: 'long', publishedAt: '2026-12-16T10:00:00Z', views: 50 }], series: [], traffic: null, findings: [], keywords: [], recs: [] });
    expect(r.summary.views).toMatchObject({ current: 1400, previous: 700, changePct: 100 }); expect(r.subscribers).toMatchObject({ available: true, change: 30 });
    expect(r.uploads.videos).toHaveLength(1); expect(r.topVideos.available).toBe(false); expect(r.traffic.note).toMatch(/No traffic/); expect(r.headline).toMatch(/up 100%/);
  });
  it('does not invent a summary without analytics', () => {
    const r = buildWeeklyReport({ periodStart: week.start, periodEnd: week.end, daily: null, stats: [], videos: [], series: [], traffic: null, findings: [], keywords: [], recs: [] });
    expect(r.summary.available).toBe(false); expect(r.headline).toMatch(/Not enough analytics/);
  });
});

describe('notifications', () => {
  const f = (code: string, severity: string, videoId?: string) => ({ code, scope: videoId ? 'video' : 'channel', videoId, severity, title: code, observed: ['obs'], possibleCauses: [], investigate: [], metrics: {}, significance: { method: '', z: null }, confidence: 0.6 }) as never;
  const now = new Date('2026-12-19T10:00:00Z');
  it('notifies for serious findings and surges, not for low-severity ones', () => {
    const n = noticesFromRun({ findings: [f('channel_views_decline', 'high'), f('video_surge', 'info', 'v1'), f('traffic_shift', 'low')], newRecs: [], videoTitles: new Map([['v1', 'Vid']]), now });
    expect(n.map((x) => x.severity)).toEqual(['warning', 'opportunity']);
  });
  it('uses stable weekly dedupe keys and caps volume', () => {
    expect(weekBucket(new Date('2026-12-19T00:00:00Z'))).toBe(weekBucket(new Date('2026-12-15T00:00:00Z')));
    const many = Array.from({ length: 30 }, (_, i) => ({ dedupeKey: `k${i}`, title: `t${i}`, priority: 90, videoId: null }));
    expect(noticesFromRun({ findings: [], newRecs: many, videoTitles: new Map(), now })).toHaveLength(MAX_NOTICES_PER_RUN);
  });
  it('only notifies for high-priority new recommendations', () => {
    expect(noticesFromRun({ findings: [], newRecs: [{ dedupeKey: 'a', title: 'x', priority: 40, videoId: null }], videoTitles: new Map(), now })).toEqual([]);
  });
});
