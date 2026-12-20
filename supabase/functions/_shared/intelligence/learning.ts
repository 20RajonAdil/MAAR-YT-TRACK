// Closes the loop: measure what happened after a creator acted on a recommendation, then learn which kinds tend to help.
import { median } from './text.ts';
import { gainOver, mad, shiftDay, type Snap } from './series.ts';

export type Verdict = 'improved' | 'no_clear_change' | 'declined' | 'not_measurable';
export interface Outcome { verdict: Verdict; beforeViews: number | null; afterViews: number | null; peerMedianChange: number | null; relativeChange: number | null; peers: number; note: string }

const WINDOW = 14; const MIN_BEFORE = 20; const THRESHOLD = 0.2;

/** Compare views gained in the 14 days after acting with the 14 days before, relative to how comparable videos changed. */
export function evaluateVideoOutcome(video: Snap[], actedAt: string, peers: Snap[][], today: string): { ready: false } | { ready: true; outcome: Outcome } {
  const acted = actedAt.slice(0, 10);
  if (today < shiftDay(acted, WINDOW)) return { ready: false };
  const before = gainOver(video, shiftDay(acted, -WINDOW), acted); const after = gainOver(video, acted, shiftDay(acted, WINDOW));
  if (before === null || after === null) return { ready: true, outcome: { verdict: 'not_measurable', beforeViews: null, afterViews: null, peerMedianChange: null, relativeChange: null, peers: 0, note: 'Not enough stored view history around that date.' } };
  if (before < MIN_BEFORE) return { ready: true, outcome: { verdict: 'not_measurable', beforeViews: Math.round(before), afterViews: Math.round(after), peerMedianChange: null, relativeChange: null, peers: 0, note: 'Too few views before the change to measure an effect reliably.' } };
  const own = Math.log((after + 1) / (before + 1));
  const peerChanges = peers.map((p) => { const b = gainOver(p, shiftDay(acted, -WINDOW), acted); const a = gainOver(p, acted, shiftDay(acted, WINDOW)); return b !== null && a !== null && b >= MIN_BEFORE ? Math.log((a + 1) / (b + 1)) : null; }).filter((x): x is number => x !== null);
  const control = peerChanges.length >= 3 ? median(peerChanges) : 0; void mad;
  const rel = own - control;
  const verdict: Verdict = rel >= THRESHOLD ? 'improved' : rel <= -THRESHOLD ? 'declined' : 'no_clear_change';
  return { ready: true, outcome: { verdict, beforeViews: Math.round(before), afterViews: Math.round(after), peerMedianChange: peerChanges.length >= 3 ? Number((Math.exp(control) - 1).toFixed(3)) : null, relativeChange: Number((Math.exp(rel) - 1).toFixed(3)), peers: peerChanges.length,
    note: peerChanges.length >= 3 ? 'Compared with comparable videos over the same dates.' : 'No comparable videos had enough history, so this is a plain before/after comparison and may reflect normal decay.' } };
}

export interface KindEffect { n: number; improved: number; hitRate: number; factor: number }
const MEASURED: Verdict[] = ['improved', 'no_clear_change', 'declined'];

/** Per-kind track record. Needs 5+ measured outcomes before it nudges priorities, and never by more than +/-20%. */
export function kindEffectiveness(history: { kind: string; verdict: Verdict }[]): Record<string, KindEffect> {
  const out: Record<string, KindEffect> = {};
  for (const h of history) {
    if (!MEASURED.includes(h.verdict)) continue;
    const e = out[h.kind] ?? { n: 0, improved: 0, hitRate: 0.5, factor: 1 }; e.n++; if (h.verdict === 'improved') e.improved++; out[h.kind] = e;
  }
  for (const e of Object.values(out)) { e.hitRate = Number(((e.improved + 1) / (e.n + 2)).toFixed(3)); e.factor = e.n >= 5 ? Number((0.8 + 0.4 * e.hitRate).toFixed(3)) : 1; }
  return out;
}
