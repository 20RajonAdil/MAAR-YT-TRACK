// YouTube keyword opportunity scoring. Works from a sample of public search results; never invents search volume.
import { clamp, contentStems, extractPhrases, median } from './text.ts';

export interface SampleVideo { videoId: string; channelId: string; title: string; tags: string[]; publishedAt: string; views: number }
export interface OwnVideo { title: string; tags: string[]; views: number }
export interface KeywordInput {
  seed: string;
  totalResultsApprox: number | null;           // from the search API: approximate and capped by YouTube
  sample: SampleVideo[];
  channelSubs: Record<string, number | null>;  // channelId -> subscriber count (API; null when hidden)
  creatorSubs: number | null;
  ownVideos: OwnVideo[];
  now: Date;
}

export interface KeywordCandidate {
  phrase: string; score: number; confidence: number;
  components: { relevance: number; demand: number; competition: number; fit: number };
  evidence: {
    videosUsing: number; sampleSize: number; titleShare: number; medianViewsPerDay: number; recentShare: number;
    medianChannelSubs: number | null; ownVideosMatched: number; ownViewsVsChannelMedian: number | null; examples: { title: string; views: number }[];
  };
}
export interface KeywordResult {
  seed: string; sampleSize: number; totalResultsApprox: number | null; candidates: KeywordCandidate[]; note: string | null;
  provenance: { api: string[]; estimate: string[]; notAvailable: string[] };
}

export const WEIGHTS = { relevance: 0.35, demand: 0.25, lowCompetition: 0.25, fit: 0.15 } as const;
const MIN_SAMPLE = 8;
const DAY = 86_400_000;

const PROVENANCE = {
  api: ['sample size', 'views', 'publish dates', 'channel subscriber counts', 'approximate result count'],
  estimate: ['relevance', 'demand signal (view velocity of matching videos)', 'competition', 'channel fit', 'opportunity score'],
  notAvailable: ['search volume (YouTube does not provide it through its official APIs)'],
};

function keysOf(texts: string[]): Set<string> {
  const s = new Set<string>();
  for (const t of texts) for (const p of extractPhrases([{ text: t, weight: 1 }], 3)) s.add(p.key);
  return s;
}

export function scoreKeywords(input: KeywordInput): KeywordResult {
  const { sample, now } = input;
  const base = { seed: input.seed, sampleSize: sample.length, totalResultsApprox: input.totalResultsApprox, provenance: PROVENANCE };
  if (sample.length < MIN_SAMPLE) return { ...base, candidates: [], note: `Only ${sample.length} public results were found, which is too few for a reliable analysis. Try a broader phrase.` };

  const N = sample.length;
  const seedStems = new Set(contentStems(input.seed));
  const velocity = sample.map((v) => v.views / Math.max(3, (now.getTime() - Date.parse(v.publishedAt)) / DAY));
  const sortedVel = [...velocity].sort((a, b) => a - b);
  const pct = (x: number) => sortedVel.filter((v) => v < x).length / Math.max(1, N - 1);

  const videoStems = sample.map((v) => new Set(contentStems(`${v.title} ${v.tags.join(' ')}`)));
  const titleKeys = sample.map((v) => keysOf([v.title]));
  const allKeys = sample.map((v, i) => new Set([...titleKeys[i], ...keysOf(v.tags)]));
  const display = new Map<string, string>();
  const doc = new Map<string, number[]>();
  sample.forEach((v, i) => {
    for (const p of [...extractPhrases([{ text: v.title, weight: 1 }]), ...extractPhrases([{ text: v.tags.join('. '), weight: 1 }])]) {
      if (!display.has(p.key)) display.set(p.key, p.display);
    }
    for (const k of allKeys[i]) { const arr = doc.get(k) ?? []; arr.push(i); doc.set(k, arr); }
  });

  const ownKeys = input.ownVideos.map((o) => keysOf([o.title, o.tags.join('. ')]));
  const ownMedian = median(input.ownVideos.map((o) => o.views));
  const marketSize = input.totalResultsApprox === null ? 0.5 : clamp(Math.log10(input.totalResultsApprox + 1) / 6);
  const creatorLog = Math.log10((input.creatorSubs ?? 0) + 1);
  const candidates: KeywordCandidate[] = [];

  for (const [key, idxs] of doc) {
    const stems = key.split(' ');
    if (idxs.length < 2) continue;
    const overlap = seedStems.size === 0 ? 0 : stems.filter((s) => seedStems.has(s)).length / seedStems.size;
    if (overlap === 0 && stems.length === 1) continue;                  // lone unrelated words are noise, however popular
    // Do the videos that use this phrase also talk about the seed topic? Popularity alone must not make a phrase relevant.
    const coOccur = seedStems.size === 0 ? 0 : idxs.filter((i) => [...seedStems].some((s) => videoStems[i].has(s))).length / idxs.length;
    const relevance = 0.4 * overlap + 0.3 * coOccur + 0.3 * Math.min(1, idxs.length / N / 0.25);
    if (relevance < 0.3 || (overlap === 0 && coOccur < 0.5)) continue;  // keeps out "viral but irrelevant" phrases

    const vel = median(idxs.map((i) => pct(velocity[i])));
    const recentShare = idxs.filter((i) => now.getTime() - Date.parse(sample[i].publishedAt) <= 90 * DAY).length / idxs.length;
    const demand = 0.7 * vel + 0.3 * recentShare;

    const titleShare = titleKeys.filter((s) => s.has(key)).length / N;
    const subs = idxs.map((i) => input.channelSubs[sample[i].channelId]).filter((s): s is number => typeof s === 'number');
    const medSubs = subs.length ? median(subs) : null;
    const authority = medSubs === null ? 0.5 : clamp((Math.log10(medSubs + 1) - creatorLog) / 3 + 0.5);
    const competition = 0.4 * clamp(titleShare / 0.5) + 0.35 * authority + 0.25 * marketSize;

    const matched = input.ownVideos.filter((_, i) => ownKeys[i].has(key));
    const ratio = matched.length >= 2 && ownMedian > 0 ? median(matched.map((m) => m.views)) / ownMedian : null;
    const fit = ratio === null ? 0.5 : clamp(0.5 + 0.25 * Math.log2(Math.max(ratio, 0.01)));

    const score = 100 * (WEIGHTS.relevance * relevance + WEIGHTS.demand * demand + WEIGHTS.lowCompetition * (1 - competition) + WEIGHTS.fit * fit);
    const confidence = clamp(idxs.length / 8) * (ratio === null ? 0.85 : 1);
    const r2 = (x: number) => Math.round(x * 100) / 100;
    candidates.push({
      phrase: display.get(key) ?? key, score: Math.round(score), confidence: r2(confidence),
      components: { relevance: r2(relevance), demand: r2(demand), competition: r2(competition), fit: r2(fit) },
      evidence: {
        videosUsing: idxs.length, sampleSize: N, titleShare: r2(titleShare), medianViewsPerDay: Math.round(median(idxs.map((i) => velocity[i]))),
        recentShare: r2(recentShare), medianChannelSubs: medSubs, ownVideosMatched: matched.length, ownViewsVsChannelMedian: ratio === null ? null : r2(ratio),
        examples: [...idxs].sort((a, b) => sample[b].views - sample[a].views).slice(0, 3).map((i) => ({ title: sample[i].title, views: sample[i].views })),
      },
    });
  }
  candidates.sort((a, b) => b.score - a.score || b.confidence - a.confidence || a.phrase.localeCompare(b.phrase));
  return { ...base, candidates: candidates.slice(0, 25), note: candidates.length === 0 ? 'No sufficiently relevant phrases were found in the results.' : null };
}
