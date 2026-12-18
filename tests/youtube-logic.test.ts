import { describe, expect, it } from 'vitest';
import { chunk, classifyVideo, mapVideoItem, parseIsoDuration, toCount } from '../supabase/functions/_shared/youtube-logic.ts';

describe('parseIsoDuration', () => {
  it.each([
    ['PT45S', 45], ['PT1M', 60], ['PT10M30S', 630], ['PT1H2M3S', 3723], ['P0D', 0], ['P1DT1H', 90000],
  ])('%s -> %i', (iso, secs) => expect(parseIsoDuration(iso)).toBe(secs));
  it('returns null for junk or missing', () => {
    expect(parseIsoDuration('nope')).toBeNull();
    expect(parseIsoDuration(undefined)).toBeNull();
  });
});

describe('classifyVideo', () => {
  it('labels live first, then shorts by duration, else long', () => {
    expect(classifyVideo(30, true)).toBe('live');
    expect(classifyVideo(60, false)).toBe('short');
    expect(classifyVideo(61, false)).toBe('long');
    expect(classifyVideo(null, false)).toBe('unknown');
  });
});

describe('toCount', () => {
  it('handles API string counters and hidden values', () => {
    expect(toCount('1234')).toBe(1234);
    expect(toCount(undefined)).toBeNull();
    expect(toCount('')).toBeNull();
    expect(toCount('abc')).toBeNull();
  });
});

describe('mapVideoItem', () => {
  it('maps a video and never touches creator_notes', () => {
    const row = mapVideoItem({
      id: 'abc', snippet: { title: 'T', publishedAt: '2026-01-01T00:00:00Z', thumbnails: { high: { url: 'h' }, default: { url: 'd' } } },
      contentDetails: { duration: 'PT30S' }, statistics: { viewCount: '10' },
    }, 'chan', 'user', '2026-12-18T00:00:00Z');
    expect(row).toMatchObject({ yt_video_id: 'abc', video_type: 'short', view_count: 10, like_count: null, thumbnail_url: 'h' });
    expect('creator_notes' in row).toBe(false);
  });
});

describe('chunk', () => {
  it('splits into groups', () => expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]));
});
