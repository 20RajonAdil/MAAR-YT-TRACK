// Text-processing primitives for the intelligence engine. Pure, deterministic, no network.

const STOP = `a about above after again all also am an and any are as at be because been before being below between both but by can could
did do does doing down during each few for from further get gets got had has have having he her here hers him his how i if in into is it its
just me more most my no nor not of off on once only or other our out over own same she should so some such than that the their them then there
these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours
video videos vs im ive dont isnt thats lets`;
export const STOPWORDS = new Set(STOP.split(/\s+/));

export function normalize(s: string): string {
  return s.toLowerCase().replace(/https?:\/\/\S+/g, ' ').replace(/['’`]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

export function tokenize(s: string): string[] {
  return normalize(s).split(' ').filter((t) => t.length >= 2 && !/^\d+$/.test(t));
}

/** Deliberately light stemming so "tutorials"/"tutorial" and "editing"/"edit" match. */
export function stem(w: string): string {
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`;
  if (w.endsWith('ing') && w.length > 5) return w.slice(0, -3);
  if (/(ss|x|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us')) return w.slice(0, -1);
  return w;
}

/** Content stems: stopwords removed, stemmed. */
export function contentStems(s: string): string[] {
  return tokenize(s).filter((t) => !STOPWORDS.has(t)).map(stem);
}

/** Split on punctuation, then into runs of consecutive non-stopword tokens (RAKE-style candidate phrases). */
export function phraseRuns(text: string): { raw: string; stem: string }[][] {
  const runs: { raw: string; stem: string }[][] = [];
  for (const segment of text.split(/[.,;:!?()[\]{}|\n\r—–/\\"“”]+/)) {
    let run: { raw: string; stem: string }[] = [];
    for (const tok of tokenize(segment)) {
      if (STOPWORDS.has(tok)) { if (run.length) runs.push(run); run = []; } else run.push({ raw: tok, stem: stem(tok) });
    }
    if (run.length) runs.push(run);
  }
  return runs;
}

export interface Phrase { key: string; display: string; score: number; count: number; size: number }
export interface PhraseField { text: string; weight: number }

/** Weighted 1-3 word phrases. Title text should carry a higher weight than description text. */
export function extractPhrases(fields: PhraseField[], maxN = 3): Phrase[] {
  const map = new Map<string, Phrase>();
  for (const f of fields) {
    for (const run of phraseRuns(f.text)) {
      for (let n = 1; n <= Math.min(maxN, run.length); n++) {
        for (let i = 0; i + n <= run.length; i++) {
          const slice = run.slice(i, i + n);
          const key = slice.map((t) => t.stem).join(' ');
          const cur = map.get(key);
          if (cur) { cur.score += f.weight; cur.count += 1; }
          else map.set(key, { key, display: slice.map((t) => t.raw).join(' '), score: f.weight, count: 1, size: n });
        }
      }
    }
  }
  return [...map.values()];
}

const containsSeq = (long: string, short: string) => ` ${long} `.includes(` ${short} `);

/** Highest-scoring phrases, preferring the longer phrase when it explains most of a shorter one's occurrences. */
export function topPhrases(phrases: Phrase[], limit: number): Phrase[] {
  const ranked = [...phrases].sort((a, b) => b.score * (1 + 0.15 * (b.size - 1)) - a.score * (1 + 0.15 * (a.size - 1)) || a.key.localeCompare(b.key));
  const out: Phrase[] = [];
  for (const p of ranked) {
    if (out.some((q) => q.size > p.size && containsSeq(q.key, p.key) && q.count >= 0.7 * p.count)) continue;
    out.push(p);
    if (out.length >= limit) break;
  }
  return out;
}

/** Term-frequency cosine similarity between two texts, over content stems. 0..1. */
export function cosineSimilarity(a: string, b: string): number {
  const tf = (s: string) => { const m = new Map<string, number>(); for (const t of contentStems(s)) m.set(t, (m.get(t) ?? 0) + 1); return m; };
  const ta = tf(a); const tb = tf(b);
  let dot = 0; let na = 0; let nb = 0;
  for (const [k, v] of ta) { na += v * v; dot += v * (tb.get(k) ?? 0); }
  for (const v of tb.values()) nb += v * v;
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

/** Fraction of `a`'s distinct content stems that also appear in `b`. 0..1 (1 when `a` has none). */
export function coverage(a: string, b: string): number {
  const sa = new Set(contentStems(a)); const sb = new Set(contentStems(b));
  if (sa.size === 0) return 1;
  let hit = 0; for (const t of sa) if (sb.has(t)) hit++;
  return hit / sa.size;
}

export const median = (xs: number[]): number => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
