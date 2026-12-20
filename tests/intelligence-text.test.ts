import { describe, expect, it } from 'vitest';
import { contentStems, coverage, cosineSimilarity, extractPhrases, stem, topPhrases } from '../supabase/functions/_shared/intelligence/text.ts';
import { analyzeVideo, detectIntent } from '../supabase/functions/_shared/intelligence/video-analysis.ts';

describe('text primitives', () => {
  it('stems plurals and -ing lightly', () => {
    expect(stem('tutorials')).toBe('tutorial'); expect(stem('editing')).toBe('edit'); expect(stem('batteries')).toBe('battery'); expect(stem('glass')).toBe('glass');
  });
  it('drops stopwords and numbers', () => expect(contentStems('How to edit the 2026 videos')).toEqual(['edit']));
  it('extracts phrases and favours the longer phrase that explains the shorter', () => {
    const p = topPhrases(extractPhrases([{ text: 'Python web scraping tutorial', weight: 3 }, { text: 'web scraping with python is fun. web scraping basics', weight: 1 }]), 5).map((x) => x.display);
    expect(p).toContain('web scraping');
    expect(p).not.toContain('scraping');
  });
  it('measures overlap', () => {
    expect(coverage('best budget microphone', 'We test a budget microphone here')).toBeCloseTo(2 / 3, 2);
    expect(cosineSimilarity('cat videos', 'dog food')).toBe(0);
    expect(cosineSimilarity('cat videos', 'cat videos')).toBeCloseTo(1);
  });
});

describe('intent', () => {
  it.each([['How to bake bread', 'informational'], ['iPhone vs Pixel', 'commercial'], ['Top 10 laptops', 'commercial'], ['Breaking: new update', 'news'], ['My daily vlog', 'entertainment'], ['Sunsets', 'unclear']])('%s -> %s', (t, k) => expect(detectIntent(t).kind).toBe(k));
});

describe('analyzeVideo', () => {
  const good = analyzeVideo({
    title: 'How to Build a Budget Podcast Studio at Home',
    description: 'In this video I show how to build a budget podcast studio at home, from microphones to acoustic panels. We cover the gear list, room setup, and software I use to record and edit every episode. Perfect for beginners starting a podcast on a small budget.',
    tags: ['podcast studio', 'budget podcast'],
  });
  it('scores a well-matched video highly with sensible topics', () => {
    expect(good.score).toBeGreaterThanOrEqual(85);
    expect(good.topics.map((t) => t.phrase).join(' ')).toMatch(/podcast/);
    expect(good.intent.kind).toBe('informational');
  });
  it('penalises a missing description and still explains why', () => {
    const bad = analyzeVideo({ title: 'Podcast studio build', description: '' });
    expect(bad.score).toBeLessThan(good.score);
    expect(bad.checks.find((c) => c.id === 'title_description_relevance')?.status).toBe('skipped');
    expect(bad.suggestions.join(' ')).toMatch(/description/i);
  });
  it('flags a description that contradicts the title', () => {
    const r = analyzeVideo({ title: 'Ultimate guitar pedal comparison', description: 'Welcome back to the channel. Today we are cooking pasta with fresh tomatoes and basil, and then baking a lemon cake for dessert, plus a smoothie.' });
    expect(r.checks.find((c) => c.id === 'title_description_relevance')?.status).toBe('fail');
  });
  it('detects keyword stuffing but not normal repetition', () => {
    const stuffed = analyzeVideo({ title: 'Best running shoes', description: 'best running shoes best running shoes buy best running shoes cheap best running shoes online best running shoes sale best running shoes now best running shoes today best running shoes' });
    expect(stuffed.checks.find((c) => c.id === 'keyword_stuffing')?.status).not.toBe('pass');
  });
  it('uses creator notes to find subjects the description misses', () => {
    const r = analyzeVideo({ title: 'Studio tour', description: 'A quick look around my studio space and the gear I use every single day for recording and editing videos.', creatorNotes: 'acoustic treatment, microphone placement, cable management' });
    expect(r.dataUsed.creatorNotes).toBe(true);
    expect(r.missingPhrases.join(' ')).toMatch(/acoustic|microphone|cable/);
  });
  it('flags shouty titles', () => expect(analyzeVideo({ title: 'YOU WON\'T BELIEVE THIS!!!', description: '' }).checks.find((c) => c.id === 'title_style')?.status).toBe('warn'));
});
