// Title/description analysis: what the video is about, whether metadata matches, and what to improve.
import { clamp, contentStems, coverage, cosineSimilarity, extractPhrases, topPhrases, tokenize, type Phrase } from './text.ts';

export interface VideoTextInput { title: string; description?: string | null; tags?: string[] | null; creatorNotes?: string | null }

export type IntentKind = 'informational' | 'commercial' | 'news' | 'entertainment' | 'unclear';
export interface Intent { label: string; kind: IntentKind; signals: string[] }

const INTENT_RULES: { label: string; kind: IntentKind; re: RegExp }[] = [
  { label: 'How-to / tutorial', kind: 'informational', re: /\b(how to|tutorial|guide|learn|step by step|for beginners|explained|tips|course)\b/ },
  { label: 'Comparison', kind: 'commercial', re: /\b(vs\.?|versus|compared?|comparison|difference between)\b/ },
  { label: 'Review', kind: 'commercial', re: /\b(review|unboxing|hands[- ]on|worth it|first look)\b/ },
  { label: 'List / roundup', kind: 'commercial', re: /(^\s*(top\s+)?\d+\s)|\b(top \d+|best)\b/ },
  { label: 'News / update', kind: 'news', re: /\b(news|update|announced?|breaking|latest|reaction|reacts?)\b/ },
  { label: 'Entertainment / story', kind: 'entertainment', re: /\b(vlog|challenge|storytime|prank|day in the life|funny|gameplay|playthrough)\b/ },
];

export function detectIntent(title: string): Intent {
  const t = title.toLowerCase();
  const hits = INTENT_RULES.filter((r) => r.re.test(t));
  if (hits.length === 0) return { label: 'General / unclear', kind: 'unclear', signals: [] };
  return { label: hits[0].label, kind: hits[0].kind, signals: hits.map((h) => h.label) };
}

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'skipped';
export interface Check { id: string; label: string; status: CheckStatus; points: number; max: number; detail: string }

export interface VideoAnalysis {
  score: number;
  topics: { phrase: string; score: number }[];
  intent: Intent;
  relevance: { titleToDescriptionSimilarity: number | null; titleCoverageInDescription: number | null };
  missingPhrases: string[];
  checks: Check[];
  suggestions: string[];
  dataUsed: { description: boolean; tags: boolean; creatorNotes: boolean };
}

const MIN_DESC = 50;

export function analyzeVideo(input: VideoTextInput): VideoAnalysis {
  const title = input.title.trim();
  const desc = (input.description ?? '').trim();
  const notes = (input.creatorNotes ?? '').trim();
  const tags = input.tags ?? [];
  const hasDesc = desc.length >= MIN_DESC;
  const checks: Check[] = [];
  const add = (id: string, label: string, status: CheckStatus, max: number, detail: string, partial = 0.5) => {
    checks.push({ id, label, status, max, detail, points: status === 'pass' ? max : status === 'warn' ? Math.round(max * partial) : 0 });
  };

  // Topics: title counts most, then tags and creator notes, then the description.
  const phrases = extractPhrases([
    { text: title, weight: 3 }, { text: tags.join('. '), weight: 2 }, { text: notes, weight: 2 }, { text: desc, weight: 1 },
  ]);
  const topics = topPhrases(phrases, 8).map((p) => ({ phrase: p.display, score: Number(p.score.toFixed(1)) }));
  const mainTopic: Phrase | undefined = topPhrases(extractPhrases([{ text: title, weight: 3 }, { text: tags.join('. '), weight: 1 }]), 1)[0];

  // Title
  const len = title.length;
  add('title_length', 'Title length', len >= 20 && len <= 70 ? 'pass' : len < 5 || len > 100 ? 'fail' : 'warn', 10,
    len >= 20 && len <= 70 ? `${len} characters, a comfortable length.` : len < 20 ? `${len} characters is short; a few more descriptive words may help people understand the video.` : `${len} characters; titles beyond roughly 70 may be cut off in search results and suggestions.`);
  const titleStems = new Set(contentStems(title));
  add('title_specific', 'Title names a subject', titleStems.size >= 2 ? 'pass' : titleStems.size === 1 ? 'warn' : 'fail', 10,
    titleStems.size >= 2 ? 'The title contains several subject words.' : 'The title has very few subject words, so search and viewers have little to go on.');
  const letters = title.replace(/[^\p{L}]/gu, '');
  const upperRatio = letters.length >= 10 ? (letters.match(/\p{Lu}/gu)?.length ?? 0) / letters.length : 0;
  const shouty = upperRatio > 0.6 || /[!?]{3,}/.test(title);
  add('title_style', 'Title style', shouty ? 'warn' : 'pass', 5, shouty ? 'Heavy capitalisation or repeated punctuation can read as spammy. Consider toning it down.' : 'No style problems detected.');

  // Description
  add('description_length', 'Description length', desc.length >= 200 ? 'pass' : desc.length >= MIN_DESC ? 'warn' : 'fail', 15,
    desc.length >= 200 ? `${desc.length} characters of description.` : desc.length >= MIN_DESC ? `${desc.length} characters. A fuller description helps viewers and search understand the video.` : 'The description is missing or very short.');

  let similarity: number | null = null; let titleCov: number | null = null;
  if (hasDesc) {
    similarity = cosineSimilarity(title, desc); titleCov = coverage(title, desc);
    add('title_description_relevance', 'Title and description agree', titleCov >= 0.6 ? 'pass' : titleCov >= 0.3 ? 'warn' : 'fail', 20,
      `${Math.round(titleCov * 100)}% of the title's subject words appear in the description.`);
    const head = desc.slice(0, 150);
    const early = mainTopic ? coverage(mainTopic.display, head) >= 0.99 : true;
    add('topic_early', 'Main topic appears early', early ? 'pass' : 'warn', 10, early ? 'The main topic is mentioned in the opening lines.' : `The main topic${mainTopic ? ` "${mainTopic.display}"` : ''} is not in the first lines, which are what most people see.`, 0.4);

    const descTokens = tokenize(desc).length || 1;
    const dense = topPhrases(extractPhrases([{ text: desc, weight: 1 }]), 3).filter((p) => p.count >= 3)
      .map((p) => ({ p, density: (p.count * p.size) / descTokens })).sort((a, b) => b.density - a.density)[0];
    const stuffed = dense && descTokens >= 20 && dense.density > 0.12 && dense.p.count >= 6;
    const heavy = dense && descTokens >= 20 && dense.density > 0.08 && dense.p.count >= 5;
    add('keyword_stuffing', 'Natural wording', stuffed ? 'fail' : heavy ? 'warn' : 'pass', 10,
      stuffed || heavy ? `"${dense!.p.display}" is repeated ${dense!.p.count} times. Repetition like this reads as keyword stuffing.` : 'No unnatural repetition detected.');
  } else {
    add('title_description_relevance', 'Title and description agree', 'skipped', 0, 'Needs a description of at least 50 characters.');
  }

  const hashtags = (desc.match(/(^|\s)#[\p{L}\p{N}_]+/gu) ?? []).length;
  add('hashtags', 'Hashtags', hashtags > 5 ? 'warn' : 'pass', 5, hashtags > 5 ? `${hashtags} hashtags. A handful is plenty, and YouTube ignores them all past 15.` : hashtags === 0 ? 'No hashtags. That is fine.' : `${hashtags} hashtag(s).`);

  // Creator notes cross-check
  let missing: string[] = [];
  const known = new Set(contentStems(`${title} ${desc}`));
  const reference = extractPhrases([{ text: title, weight: 3 }, { text: tags.join('. '), weight: 2 }, { text: notes, weight: 2 }]);
  missing = topPhrases(reference, 12).filter((p) => p.key.split(' ').some((s) => !known.has(s)) && p.score >= 2).slice(0, 5).map((p) => p.display);
  if (notes.length > 0) {
    const nc = coverage(notes, `${title} ${desc}`);
    add('notes_alignment', 'Description covers what you said the video contains', nc >= 0.5 ? 'pass' : nc >= 0.25 ? 'warn' : 'fail', 10,
      `${Math.round(nc * 100)}% of the subjects you described appear in the title or description.`);
  }

  const active = checks.filter((c) => c.status !== 'skipped');
  const maxTotal = active.reduce((a, c) => a + c.max, 0);
  const score = maxTotal === 0 ? 0 : Math.round((active.reduce((a, c) => a + c.points, 0) / maxTotal) * 100);

  const suggestions: string[] = [];
  const bad = (id: string) => checks.find((c) => c.id === id && (c.status === 'warn' || c.status === 'fail'));
  if (bad('description_length')) suggestions.push('Write a fuller description: say what the video covers and who it is for, in plain sentences.');
  if (missing.length > 0 && (hasDesc || notes)) suggestions.push(`Mention these subjects naturally if the video really covers them: ${missing.join(', ')}.`);
  if (bad('topic_early') && mainTopic) suggestions.push(`Bring the main topic ("${mainTopic.display}") into the first one or two lines of the description.`);
  if (bad('title_description_relevance')) suggestions.push('Make sure the title and description describe the same thing, and that the title reflects what the video actually delivers.');
  if (bad('keyword_stuffing')) suggestions.push('Reduce repetition: mention each phrase once or twice, naturally.');
  if (bad('title_length')) suggestions.push(len > 70 ? 'Shorten the title so the important words come first.' : 'Add a little more detail to the title.');
  if (bad('title_style')) suggestions.push('Tone down capitals and exclamation marks in the title.');
  if (bad('hashtags')) suggestions.push('Keep hashtags to a few that are genuinely relevant.');

  return {
    score: clamp(score, 0, 100), topics, intent: detectIntent(title),
    relevance: { titleToDescriptionSimilarity: similarity === null ? null : Number(similarity.toFixed(3)), titleCoverageInDescription: titleCov === null ? null : Number(titleCov.toFixed(3)) },
    missingPhrases: missing, checks, suggestions,
    dataUsed: { description: hasDesc, tags: tags.length > 0, creatorNotes: notes.length > 0 },
  };
}
