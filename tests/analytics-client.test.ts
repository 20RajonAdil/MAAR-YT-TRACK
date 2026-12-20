import { describe, expect, it } from 'vitest';
import {
  change, detectSurges, fillDays, parseDailySnapshot, sumWindow, topGrowthSource, trafficChanges, trafficLabel, type DayRow,
} from '../src/lib/analytics';

const day = (d: string, views: number, extra: Partial<DayRow> = {}): DayRow =>
  ({ day: d, views, minutes: views * 2, avgViewDuration: 60, subsGained: 0, subsLost: 0, likes: 0, comments: 0, shares: 0, ...extra });

describe('parseDailySnapshot / fillDays', () => {
  it('parses stored rows and sorts them', () => {
    const rows = parseDailySnapshot({ columns: [], rows: [{ day: '2026-12-02', views: '5' }, { day: '2026-12-01', views: 3 }] });
    expect(rows.map((r) => r.day)).toEqual(['2026-12-01', '2026-12-02']);
    expect(rows[0].views).toBe(3);
    expect(rows[1].views).toBe(5);
  });
  it('tolerates missing or malformed data', () => {
    expect(parseDailySnapshot(undefined)).toEqual([]);
    expect(parseDailySnapshot({ rows: 'x' })).toEqual([]);
  });
  it('fills omitted days with zeros', () => {
    const filled = fillDays([day('2026-12-01', 4), day('2026-12-03', 6)], '2026-12-01', '2026-12-04');
    expect(filled.map((r) => r.views)).toEqual([4, 0, 6, 0]);
  });
});

describe('sumWindow', () => {
  it('sums a range, weights average duration by views, and nets subscribers', () => {
    const rows = [
      day('2026-12-01', 100, { avgViewDuration: 30, subsGained: 5, subsLost: 1 }),
      day('2026-12-02', 300, { avgViewDuration: 70, subsGained: 2, subsLost: 0 }),
      day('2026-12-09', 999),
    ];
    const t = sumWindow(rows, '2026-12-01', '2026-12-02');
    expect(t.views).toBe(400);
    expect(t.avgViewDuration).toBe((30 * 100 + 70 * 300) / 400);
    expect(t.netSubscribers).toBe(6);
    expect(t.watchHours).toBeCloseTo(800 / 60);
  });
});

describe('change', () => {
  it('computes delta and percentage', () => {
    expect(change(150, 100)).toMatchObject({ delta: 50, pct: 50, lowVolume: false });
  });
  it('gives no percentage from a zero base', () => expect(change(10, 0).pct).toBeNull());
  it('flags tiny numbers as low volume', () => expect(change(9, 3).lowVolume).toBe(true));
});

describe('detectSurges', () => {
  const flat = (n: number, v = 10) => Array.from({ length: n }, (_, i) => day(`2026-11-${String(i + 1).padStart(2, '0')}`, v + (i % 2)));
  it('finds the first day of a genuine jump only once', () => {
    const rows = [...flat(20), day('2026-11-21', 120), day('2026-11-22', 140)];
    const s = detectSurges(rows);
    expect(s).toHaveLength(1);
    expect(s[0].day).toBe('2026-11-21');
    expect(s[0].ratio).toBeGreaterThan(5);
  });
  it('ignores normal fluctuation', () => expect(detectSurges(flat(40))).toEqual([]));
  it('ignores small absolute jumps (below the minimum volume)', () => {
    expect(detectSurges([...flat(20, 1), day('2026-11-21', 8)])).toEqual([]);
  });
  it('needs enough history for a baseline', () => expect(detectSurges(flat(10))).toEqual([]));
});

describe('traffic changes', () => {
  const cur = [{ source: 'YT_SEARCH', views: 300, minutes: 0 }, { source: 'BROWSE', views: 100, minutes: 0 }];
  const prev = [{ source: 'YT_SEARCH', views: 100, minutes: 0 }, { source: 'BROWSE', views: 120, minutes: 0 }, { source: 'EXT_URL', views: 30, minutes: 0 }];
  it('compares periods including sources that disappeared', () => {
    const c = trafficChanges(cur, prev);
    expect(c[0]).toMatchObject({ source: 'YT_SEARCH', delta: 200, pct: 200 });
    expect(c.find((x) => x.source === 'EXT_URL')).toMatchObject({ current: 0, delta: -30 });
  });
  it('names the biggest growth source and its share of gross growth', () => {
    const g = topGrowthSource(trafficChanges(cur, prev));
    expect(g).toMatchObject({ source: 'YT_SEARCH', delta: 200, shareOfGrowth: 1 });
  });
  it('reports no growth source when total views fell', () => {
    expect(topGrowthSource(trafficChanges(prev, cur))).toBeNull();
  });
  it('labels known and unknown source codes', () => {
    expect(trafficLabel('RELATED_VIDEO')).toBe('Suggested videos');
    expect(trafficLabel('SOME_NEW_TYPE')).toBe('Some new type');
  });
});
