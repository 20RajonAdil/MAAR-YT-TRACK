import { describe, expect, it } from 'vitest';
import { addDays, analyticsPeriods, needsRefresh, normalizeReport } from '../supabase/functions/_shared/analytics-logic.ts';

describe('analyticsPeriods', () => {
  const now = new Date('2026-12-18T15:00:00Z');
  it('ends yesterday and is exactly N days long', () => {
    const p = analyticsPeriods(28, now);
    expect(p.end).toBe('2026-12-17');
    expect(p.start).toBe('2026-11-20');
    expect(addDays(p.end, -27)).toBe(p.start);
  });
  it('previous period is adjacent, equal-length and non-overlapping', () => {
    const p = analyticsPeriods(7, now);
    expect(p.prevEnd).toBe(addDays(p.start, -1));
    expect(addDays(p.prevEnd, -6)).toBe(p.prevStart);
  });
  it('history covers the longest window plus its previous period', () => {
    const p = analyticsPeriods(90, now);
    expect(p.historyStart <= p.prevStart).toBe(true);
  });
  it('handles month and year boundaries', () => {
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(analyticsPeriods(7, new Date('2027-01-03T00:00:00Z')).end).toBe('2027-01-02');
  });
});

describe('needsRefresh', () => {
  const now = new Date('2026-12-18T12:00:00Z');
  it('fetches when never fetched', () => expect(needsRefresh(null, '2026-12-17', now)).toBe(true));
  it('re-fetches recent periods only after the TTL', () => {
    expect(needsRefresh('2026-12-18T10:00:00Z', '2026-12-17', now)).toBe(false);
    expect(needsRefresh('2026-12-18T04:00:00Z', '2026-12-17', now)).toBe(true);
  });
  it('treats data fetched after the period settled as final', () => {
    expect(needsRefresh('2026-12-10T00:00:00Z', '2026-12-05', now)).toBe(false);
  });
  it('does not treat data fetched too early as final', () => {
    // fetched the day after the period ended: data could still change, so the TTL applies
    expect(needsRefresh('2026-12-06T00:00:00Z', '2026-12-05', now)).toBe(true);
  });
});

describe('normalizeReport', () => {
  it('keys rows by column name', () => {
    const r = normalizeReport({ columnHeaders: [{ name: 'day' }, { name: 'views' }], rows: [['2026-12-01', 5], ['2026-12-02', 7]] });
    expect(r.columns).toEqual(['day', 'views']);
    expect(r.rows[1]).toEqual({ day: '2026-12-02', views: 7 });
  });
  it('handles an empty report', () => expect(normalizeReport({})).toEqual({ columns: [], rows: [] }));
});
