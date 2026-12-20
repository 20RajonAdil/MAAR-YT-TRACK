import { describe, expect, it } from 'vitest';
import { scoreKeywords, type SampleVideo } from '../supabase/functions/_shared/intelligence/keywords.ts';
import { analyzeUploadTimes, localParts, localPerformance, weekdayAudience } from '../supabase/functions/_shared/intelligence/upload-time.ts';
import { gainOver, shiftDay } from '../supabase/functions/_shared/intelligence/series.ts';

const now = new Date('2026-12-19T12:00:00Z');
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();
const mk = (i: number, title: string, views: number, age = 20, ch = `c${i}`): SampleVideo => ({ videoId: `v${i}`, channelId: ch, title, tags: [], publishedAt: daysAgo(age), views });

describe('keyword scoring', () => {
  const sample: SampleVideo[] = [
    mk(1, 'Podcast studio setup on a budget', 90000, 30), mk(2, 'Budget podcast studio setup tour', 60000, 40), mk(3, 'Home podcast studio setup guide', 50000, 25),
    mk(4, 'Podcast microphone setup tips', 20000, 60), mk(5, 'Best podcast microphone for beginners', 15000, 80), mk(6, 'Podcast microphone review', 12000, 20),
    mk(7, 'Celebrity drama you must see', 9_000_000, 5), mk(8, 'Celebrity drama explained', 8_000_000, 6), mk(9, 'Podcast studio acoustic panels', 7000, 100), mk(10, 'Cat videos compilation', 5_000_000, 3),
  ];
  const subs = Object.fromEntries(sample.map((s) => [s.channelId, 20000]));
  const r = scoreKeywords({ seed: 'podcast studio', totalResultsApprox: 300000, sample, channelSubs: subs, creatorSubs: 5000, ownVideos: [], now });

  it('returns scored candidates with transparent components and evidence', () => {
    expect(r.candidates.length).toBeGreaterThan(0);
    const top = r.candidates[0];
    expect(top.score).toBeGreaterThan(0); expect(top.score).toBeLessThanOrEqual(100);
    expect(top.components).toHaveProperty('competition'); expect(top.evidence.examples.length).toBeGreaterThan(0);
  });
  it('does not recommend irrelevant viral phrases', () => {
    expect(r.candidates.map((c) => c.phrase).join('|')).not.toMatch(/celebrity|drama|cat/);
  });
  it('is explicit that search volume is unavailable', () => expect(r.provenance.notAvailable.join(' ')).toMatch(/search volume/));
  it('refuses to analyse a tiny sample', () => {
    const t = scoreKeywords({ seed: 'x', totalResultsApprox: null, sample: sample.slice(0, 3), channelSubs: {}, creatorSubs: null, ownVideos: [], now });
    expect(t.candidates).toEqual([]); expect(t.note).toMatch(/too few/);
  });
  it('rewards phrases that have worked on the creator\'s own channel', () => {
    const own = [{ title: 'Podcast studio build', tags: [], views: 10000 }, { title: 'My podcast studio tour', tags: [], views: 12000 }, { title: 'Random vlog', tags: [], views: 500 }, { title: 'Another vlog', tags: [], views: 400 }];
    const withOwn = scoreKeywords({ seed: 'podcast studio', totalResultsApprox: 300000, sample, channelSubs: subs, creatorSubs: 5000, ownVideos: own, now });
    const a = r.candidates.find((c) => c.phrase === 'podcast studio')!; const b = withOwn.candidates.find((c) => c.phrase === 'podcast studio')!;
    expect(b.components.fit).toBeGreaterThan(a.components.fit); expect(b.evidence.ownVideosMatched).toBe(2);
  });
  it('treats bigger competing channels as harder', () => {
    const big = scoreKeywords({ seed: 'podcast studio', totalResultsApprox: 300000, sample, channelSubs: Object.fromEntries(sample.map((s) => [s.channelId, 5_000_000])), creatorSubs: 5000, ownVideos: [], now });
    expect(big.candidates.find((c) => c.phrase === 'podcast studio')!.components.competition).toBeGreaterThan(r.candidates.find((c) => c.phrase === 'podcast studio')!.components.competition);
  });
});

describe('upload time analysis', () => {
  it('converts to the creator\'s time zone', () => {
    expect(localParts('2026-12-18T23:30:00Z', 'Asia/Tokyo')).toEqual({ weekday: 6, hour: 8 });   // Saturday 08:30 JST
    expect(localParts('2026-12-18T23:30:00Z', 'Not/AZone').hour).toBe(23);                       // falls back to UTC
  });
  it('normalises views against neighbouring uploads', () => {
    const p = localPerformance([10, 10, 10, 100, 10, 10, 10]);
    expect(p[3]).toBeGreaterThan(0.85); expect(p[0]).toBeLessThan(0.5);
  });
  it('says there is not enough data instead of guessing', () => {
    const few = Array.from({ length: 6 }, (_, i) => ({ publishedAt: daysAgo(30 + i), views: 100, type: 'long' }));
    const r = analyzeUploadTimes(few, 'long', 'UTC', now);
    expect(r.confidence).toBe('insufficient'); expect(r.windows).toEqual([]);
  });
  it('finds a genuinely stronger slot and reports it with confidence tied to sample size', () => {
    const vids = Array.from({ length: 48 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 5, 1 + Math.floor(i * 3), i % 2 === 0 ? 18 : 8));   // alternate Evening-ish vs morning
      const strong = i % 2 === 0;
      return { publishedAt: d.toISOString(), views: strong ? 5000 + i * 10 : 1000 + i * 10, type: 'long' };
    });
    const r = analyzeUploadTimes(vids, 'long', 'UTC', now);
    expect(r.windows.length).toBeGreaterThan(0);
    expect(r.blocks[0].label).toMatch(/Afternoon/);
    expect(['medium', 'high']).toContain(r.confidence);
    expect(r.disclaimer).toMatch(/no upload time guarantees/);
  });
  it('does not claim a pattern in random data', () => {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const vids = Array.from({ length: 40 }, (_, i) => ({ publishedAt: new Date(Date.UTC(2026, 4, 1 + i * 3, Math.floor(rnd() * 24))).toISOString(), views: Math.floor(rnd() * 5000), type: 'long' }));
    const r = analyzeUploadTimes(vids, 'long', 'UTC', now);
    expect(r.windows.every((w) => w.confidence !== 'high')).toBe(true);
  });
  it('summarises weekday audience share from daily rows', () => {
    const rows = Array.from({ length: 28 }, (_, i) => ({ day: shiftDay('2026-11-01', i), views: new Date(`${shiftDay('2026-11-01', i)}T00:00:00Z`).getUTCDay() === 6 ? 200 : 100 }));
    const w = weekdayAudience(rows);
    expect(w.find((x) => x.weekday === 'Saturday')!.share).toBeGreaterThan(w.find((x) => x.weekday === 'Monday')!.share);
  });
});

describe('gainOver', () => {
  const snaps = [{ date: '2026-12-01', views: 100 }, { date: '2026-12-08', views: 170 }, { date: '2026-12-15', views: 200 }];
  it('computes gains from cumulative counters', () => {
    expect(gainOver(snaps, '2026-12-08', '2026-12-15')).toBeCloseTo(30);
    expect(gainOver(snaps, '2026-12-01', '2026-12-08')).toBeCloseTo(70);
  });
  it('returns null when history does not cover the window', () => expect(gainOver(snaps, '2026-11-01', '2026-12-08')).toBeNull());
});
