// Model-free assistant: rule-based intent recognition + templated answers computed from stored data.
// It only states what the data in `AssistantContext` supports, and says so when data is missing.
import { contentStems } from './text.ts';
import type { Finding } from './health.ts';
import type { UploadTimeResult } from './upload-time.ts';
import type { KeywordCandidate } from './keywords.ts';
import type { VideoAnalysis } from './video-analysis.ts';

export type Intent = 'best_video' | 'worst_video' | 'change' | 'keywords' | 'improvements' | 'upload_time' | 'traffic' | 'subscribers' | 'video_improve' | 'capabilities' | 'unknown';
export interface Parsed { intent: Intent; days: 7 | 28 | 90; direction: 'up' | 'down' | null; quoted: string | null; mentionsSubscribers: boolean }

export function parseQuestion(q: string): Parsed {
  const t = q.toLowerCase().replace(/\s+/g, ' ').trim();
  const days = /\b7[- ]?days?\b|\b(last|this|past) week\b/.test(t) ? 7 : /\b90[- ]?days?\b|\bquarter\b|\b3 months\b/.test(t) ? 90 : 28;
  const down = /\b(drop|dropp\w*|declin\w*|fell|fall\w*|down|slow\w*|decreas\w*|dip\w*|worse|stopp\w*|lost|lose)\b/.test(t);
  const up = /\b(rise|rose|rising|up|grow\w*|grew|increas\w*|spik\w*|surg\w*|jump\w*)\b/.test(t);
  const quoted = /["“”']([^"“”']{3,120})["“”']/.exec(q)?.[1] ?? null;
  let intent: Intent = 'unknown';
  if (/^(hi|hello|hey|thanks|thank you)\b/.test(t) || /\b(what can you (do|answer)|how do you work|capabilities|what do you know|help me)\b/.test(t)) intent = 'capabilities';
  else if (/\b(improve|fix|optimi[sz]e|rewrite|better|weak)\b.*\b(title|description|metadata|tags)\b|\b(title|description|metadata)\b.*\b(improve|fix|better|weak|good)\b/.test(t)) intent = 'video_improve';
  else if (/\b(when|what time|which day|best (time|day))\b.*\b(upload|post|publish|release)\b|\bupload (time|schedule)\b|\bpublishing (time|window)/.test(t)) intent = 'upload_time';
  else if (/\b(keywords?|topic ideas?|video ideas?|content ideas?|opportunit\w*)\b|what (should|can|could) i (make|film|post|create|cover)/.test(t)) intent = 'keywords';
  else if (/\btraffic\b|where (do|are|did) (my )?(viewers|views|audience|people)|how (do|are|did) people (find|finding)/.test(t)) intent = 'traffic';
  else if (/\b(why|what happened|what changed|reason|explain|how come)\b/.test(t) || down || up) intent = /\bsubscribers?\b/.test(t) && !/\bvideo\b/.test(t) && !down && !up ? 'subscribers' : 'change';
  else if (/\b(worst|lowest|least|weakest|underperform\w*)\b/.test(t)) intent = 'worst_video';
  else if (/\b(best|top|most (popular|viewed|watched|successful)|highest)\b/.test(t) && /\b(video|performing|views|content|short)/.test(t)) intent = 'best_video';
  else if (/\b(subscribers?|subs|followers)\b/.test(t)) intent = 'subscribers';
  else if (/\b(improve|next|focus|priorit\w*|recommend\w*|should i (do|work)|to ?do|advice|suggest\w*)\b/.test(t)) intent = 'improvements';
  return { intent, days, direction: down ? 'down' : up ? 'up' : null, quoted, mentionsSubscribers: /\bsubscribers?\b/.test(t) };
}

export interface VideoLite { id: string; title: string; type: string; views: number; publishedAt: string | null }
export type VideoRef = { kind: 'found'; video: VideoLite } | { kind: 'ambiguous'; candidates: VideoLite[] } | { kind: 'none' };

const GENERIC = new Set(['why', 'drop', 'dropp', 'view', 'perform', 'happen', 'change', 'improv', 'fix', 'titl', 'descript', 'video', 'short', 'channel', 'last', 'week', 'month', 'day', 'doing', 'better']);

/** Find which video the question is about: quoted title, "latest video", "it"/"this video", or a confident title match. */
export function resolveVideo(q: string, videos: VideoLite[], lastVideoId: string | null): VideoRef {
  const t = q.toLowerCase();
  const byStems = (text: string) => {
    const qs = new Set(contentStems(text).filter((s) => !GENERIC.has(s)));
    const scored = videos.map((v) => { const ts = new Set(contentStems(v.title)); const shared = [...ts].filter((s) => qs.has(s)).length; return { v, shared, score: ts.size === 0 ? 0 : shared / ts.size, size: ts.size }; })
      .filter((x) => x.shared >= Math.min(2, x.size) && x.score >= 0.6).sort((a, b) => b.score - a.score || b.shared - a.shared);
    if (scored.length === 0) return null;
    const tied = scored.filter((x) => x.score >= scored[0].score - 0.1 && x.shared >= scored[0].shared);
    return tied.length > 1 ? ({ kind: 'ambiguous', candidates: tied.slice(0, 3).map((x) => x.v) } as VideoRef) : ({ kind: 'found', video: scored[0].v } as VideoRef);
  };
  const quoted = /["“”]([^"“”]{3,120})["“”]/.exec(q)?.[1];
  if (quoted) { const m = byStems(quoted); if (m) return m; }
  if (/\b(latest|newest|most recent|last)\b.*\b(video|upload|short)\b|\bmy (latest|newest|last) (one)?\b/.test(t)) {
    const latest = [...videos].filter((v) => v.publishedAt).sort((a, b) => Date.parse(b.publishedAt!) - Date.parse(a.publishedAt!))[0];
    if (latest) return { kind: 'found', video: latest };
  }
  const named = byStems(q); if (named) return named;
  if (lastVideoId && /\b(it|this video|that video|this one|that one|the same video)\b/.test(t)) { const v = videos.find((x) => x.id === lastVideoId); if (v) return { kind: 'found', video: v }; }
  return { kind: 'none' };
}

export interface SourcePoint { source: string; views: number }
export interface AssistantContext {
  channel: { title: string; subscribers: number | null; subscribersHidden: boolean; totalViews: number | null; videoCount: number | null; lastSyncedAt: string | null; analyticsAuthorized: boolean };
  videos: VideoLite[];
  daily: { rows: { day: string; views: number; minutes: number; subsGained: number; subsLost: number }[]; end: string; fetchedAt: string } | null;
  traffic: { current: SourcePoint[]; previous: SourcePoint[]; days: number; fetchedAt: string | null } | null;
  topVideos: { videoId: string | null; title: string | null; views: number }[] | null;
  health: { findings: Finding[]; computedAt: string } | null;
  recs: { title: string; priority: number; rationale: string }[];
  upload: Record<string, UploadTimeResult | null>;
  keywords: { seed: string; createdAt: string; top: KeywordCandidate[] } | null;
  video: { id: string; title: string; type: string; views: number; likes: number | null; comments: number | null; publishedAt: string | null; gain7: number | null; prev7: number | null; snapshotDays: number; analysis: VideoAnalysis | null; findings: Finding[] } | null;
}
export interface Reply { text: string; followUps: string[]; sources: string[]; videoId: string | null; grounded: boolean }

const n = (x: number) => Math.round(x).toLocaleString('en');
const pc = (c: number, p: number) => (p === 0 ? null : ((c - p) / p) * 100);
const pcText = (v: number | null) => (v === null ? 'no earlier data to compare' : `${v >= 0 ? '+' : ''}${v.toFixed(0)}%`);
const date = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const SRC: Record<string, string> = { YT_SEARCH: 'YouTube search', RELATED_VIDEO: 'Suggested videos', BROWSE: 'Browse features', EXT_URL: 'External sources', NOTIFICATION: 'Notifications', SHORTS: 'Shorts feed', SUBSCRIBER: 'Subscriptions feed', NO_LINK_OTHER: 'Direct or unknown', PLAYLIST: 'Playlists', YT_CHANNEL: 'Channel pages' };
const srcName = (c: string) => SRC[c] ?? c.toLowerCase().replace(/_/g, ' ');
const reply = (text: string, o: Partial<Reply> = {}): Reply => ({ text, followUps: [], sources: [], videoId: null, grounded: true, ...o });
const NO_DATA = (what: string, fix: string) => reply(`I don't have ${what} stored yet, so I can't answer that without guessing. ${fix}`, { grounded: false });

function windows(daily: NonNullable<AssistantContext['daily']>, days: number) {
  const shift = (d: string, k: number) => new Date(Date.parse(`${d}T00:00:00Z`) + k * 86_400_000).toISOString().slice(0, 10);
  const cs = shift(daily.end, -(days - 1)); const pe = shift(cs, -1); const ps = shift(pe, -(days - 1));
  const tot = (a: string, b: string) => daily.rows.filter((r) => r.day >= a && r.day <= b).reduce((t, r) => ({ views: t.views + r.views, hours: t.hours + r.minutes / 60, net: t.net + r.subsGained - r.subsLost }), { views: 0, hours: 0, net: 0 });
  return { cur: tot(cs, daily.end), prev: tot(ps, pe), cs, ce: daily.end, ps, pe, hasPrev: daily.rows.some((r) => r.day <= pe) };
}

function answerBest(ctx: AssistantContext): Reply {
  if (ctx.topVideos?.length) {
    const t = ctx.topVideos.slice(0, 3).map((v, i) => `${i + 1}. **${v.title ?? 'Unknown video'}**: ${n(v.views)} views`).join('\n');
    return reply(`Your top videos over the last 28 days (YouTube Analytics):\n${t}`, { sources: ['YouTube Analytics, last 28 days'], videoId: ctx.topVideos[0].videoId, followUps: ctx.topVideos[0].title ? [`How is "${ctx.topVideos[0].title}" doing?`] : [] });
  }
  const top = [...ctx.videos].sort((a, b) => b.views - a.views).slice(0, 3);
  if (top.length === 0) return NO_DATA('any videos', 'Connect your channel and run a sync first.');
  return reply(`I don't have recent analytics stored, so this is by lifetime views:\n${top.map((v, i) => `${i + 1}. **${v.title}**: ${n(v.views)} views`).join('\n')}\nOpen the Analytics page to load recent per-video data.`, { sources: ['YouTube Data API lifetime view counts'], videoId: top[0].id, followUps: [`How is "${top[0].title}" doing?`] });
}

function answerWorst(ctx: AssistantContext): Reply {
  const old = ctx.videos.filter((v) => v.publishedAt && Date.now() - Date.parse(v.publishedAt) > 30 * 86_400_000);
  if (old.length < 5) return NO_DATA('enough older videos to compare fairly', 'Videos need to be at least 30 days old, and I need at least 5 of them.');
  const med = (type: string) => { const xs = old.filter((v) => v.type === type).map((v) => v.views).sort((a, b) => a - b); return xs.length ? xs[Math.floor(xs.length / 2)] : 0; };
  const low = old.map((v) => ({ v, ratio: med(v.type) > 0 ? v.views / med(v.type) : 1 })).sort((a, b) => a.ratio - b.ratio).slice(0, 3);
  return reply(`Compared with the typical video of the same format, these older videos have the fewest views:\n${low.map((x, i) => `${i + 1}. **${x.v.title}**: ${n(x.v.views)} views (${Math.round(x.ratio * 100)}% of the typical ${x.v.type === 'short' ? 'Short' : 'long-form video'})`).join('\n')}\nViews alone do not measure quality: topic, audience size and age all matter.`, { sources: ['YouTube Data API lifetime view counts'], videoId: low[0].v.id, followUps: [`How can I improve the title of "${low[0].v.title}"?`] });
}

function answerChannelChange(ctx: AssistantContext, p: Parsed): Reply {
  if (!ctx.channel.analyticsAuthorized) return NO_DATA('analytics access for this channel', 'Reconnect it from Settings and grant every permission.');
  if (!ctx.daily) return NO_DATA('analytics for your channel', 'Open the Analytics page once so I can load them.');
  const w = windows(ctx.daily, p.days); const lines: string[] = [];
  const vp = pc(w.cur.views, w.prev.views);
  lines.push(`**What the data shows (last ${p.days} days vs the ${p.days} before, to ${date(w.ce)}):**`);
  lines.push(`- Views: ${n(w.cur.views)} vs ${n(w.prev.views)} (${pcText(vp)})`);
  lines.push(`- Watch time: ${n(w.cur.hours)} h vs ${n(w.prev.hours)} h (${pcText(pc(w.cur.hours, w.prev.hours))})`);
  lines.push(`- Net subscribers: ${w.cur.net >= 0 ? '+' : ''}${n(w.cur.net)} vs ${w.prev.net >= 0 ? '+' : ''}${n(w.prev.net)}`);
  if (!w.hasPrev) lines.push('The earlier period has little stored history, so treat these comparisons with caution.');
  if (vp !== null && p.direction === 'down' && vp > 5) lines.push(`Views are actually **up** ${vp.toFixed(0)}% in this period, so I can't confirm a drop.`);
  if (vp !== null && p.direction === 'up' && vp < -5) lines.push(`Views are actually **down** ${Math.abs(vp).toFixed(0)}% in this period, so I can't confirm a rise.`);
  const f = (ctx.health?.findings ?? []).filter((x) => x.scope === 'channel');
  if (f.length) {
    lines.push('**Unusual changes the health check found:**');
    for (const x of f.slice(0, 3)) { lines.push(`- ${x.title}. ${x.observed[0]}`); for (const c of x.possibleCauses.slice(0, 2)) lines.push(`  - Possible (not confirmed): ${c}`); }
  } else if (ctx.health) lines.push(vp !== null && Math.abs(vp) < 15 ? 'The health check found nothing unusual: this is within normal fluctuation.' : 'The health check found no statistically unusual change.');
  else lines.push('I have not run the health check yet. Press Update insights for a statistical comparison.');
  if (ctx.traffic && ctx.traffic.previous.length) {
    const all = new Set([...ctx.traffic.current, ...ctx.traffic.previous].map((s) => s.source));
    const d = [...all].map((s) => ({ s, d: (ctx.traffic!.current.find((x) => x.source === s)?.views ?? 0) - (ctx.traffic!.previous.find((x) => x.source === s)?.views ?? 0) })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d))[0];
    if (d && d.d !== 0) lines.push(`Largest traffic-source movement (${ctx.traffic.days}-day windows): **${srcName(d.s)}**, ${d.d > 0 ? '+' : ''}${n(d.d)} views.`);
  }
  lines.push('I describe what changed. I cannot see why viewers behaved differently beyond what these numbers show.');
  return reply(lines.join('\n'), { sources: [`YouTube Analytics daily data, fetched ${date(ctx.daily.fetchedAt)}`, ctx.health ? `Health check, ${date(ctx.health.computedAt)}` : ''].filter(Boolean), followUps: ['Where do my viewers come from?', 'What should I improve next?'] });
}

function answerVideoChange(ctx: AssistantContext, p: Parsed): Reply {
  const v = ctx.video; if (!v) return reply('I could not tell which video you mean.', { grounded: false });
  const lines = [`**${v.title}**: ${n(v.views)} lifetime views${v.likes !== null ? `, ${n(v.likes)} likes` : ''}${v.publishedAt ? `, published ${date(v.publishedAt)}` : ''}.`];
  if (v.gain7 !== null && v.prev7 !== null) {
    lines.push(`It gained about ${n(v.gain7)} views in the last 7 days versus about ${n(v.prev7)} in the 7 days before (${pcText(pc(v.gain7, v.prev7))}). Older videos normally slow down, so the health check compares it with similar videos.`);
    if (p.direction === 'down' && v.prev7 > 0 && v.gain7 >= v.prev7) lines.push('That is not a decline, so I cannot confirm a drop.');
  } else lines.push(`I only have view counters for ${v.snapshotDays} day(s) of this video, which is not enough for a week-on-week comparison yet. This improves as your channel is synced on more days.`);
  if (v.findings.length) { for (const f of v.findings.slice(0, 2)) { lines.push(`**${f.title}.** ${f.observed.join(' ')}`); for (const c of f.possibleCauses.slice(0, 2)) lines.push(`- Possible (not confirmed): ${c}`); } }
  else if (v.gain7 !== null) lines.push('The health check has not flagged anything unusual for this video.');
  if (v.analysis && v.analysis.score < 65) lines.push(`Its title/description score is ${v.analysis.score}/100. Worth checking: ${v.analysis.suggestions.slice(0, 2).join(' ')}`);
  lines.push('I cannot see traffic sources for individual videos unless you have opened its page, and I never guess at causes the data does not show.');
  return reply(lines.join('\n'), { videoId: v.id, sources: ['YouTube Data API counters and stored health findings'], followUps: [`How can I improve the title of "${v.title}"?`] });
}

function answerKeywords(ctx: AssistantContext): Reply {
  if (!ctx.keywords?.top.length) return reply("I haven't researched any keywords for you yet. Run a search on the Keywords page (each one uses YouTube API quota, so I can't run them from chat), and I'll summarise the results here.", { grounded: false });
  const k = ctx.keywords;
  return reply(`From your research on "${k.seed}" (${date(k.createdAt)}), the strongest opportunities are:\n${k.top.slice(0, 5).map((c, i) => `${i + 1}. **${c.phrase}**: score ${c.score}/100, ${c.confidence >= 0.7 ? 'high' : c.confidence >= 0.45 ? 'medium' : 'low'} confidence`).join('\n')}\nScores are estimates from public results and your channel's history. YouTube does not provide search volume.`, { sources: [`Keyword research on "${k.seed}", ${date(k.createdAt)}`], followUps: ['What should I improve next?'] });
}

function answerImprove(ctx: AssistantContext): Reply {
  if (!ctx.recs.length) return NO_DATA('any recommendations', 'Press Update insights on the Recommendations page and I can summarise them.');
  return reply(`Your highest-priority recommendations:\n${ctx.recs.slice(0, 3).map((r, i) => `${i + 1}. **${r.title}** (priority ${r.priority}). ${r.rationale}`).join('\n')}\nPriority combines impact, confidence and effort. Open the Recommendations page for the evidence.`, { sources: ['Stored recommendations'], followUps: ['What keyword opportunities exist?'] });
}

function answerUpload(ctx: AssistantContext): Reply {
  const parts: string[] = []; let any = false;
  for (const [type, label] of [['long', 'Long-form'], ['short', 'Shorts']] as const) {
    const r = ctx.upload[type]; if (!r) continue;
    if (r.confidence === 'insufficient' || !r.windows[0]) parts.push(`${label}: ${r.message}`); else { any = true; parts.push(`${label}: ${r.windows[0].label} (${r.confidence} confidence, ${r.windows[0].n} past uploads in that slot)`); }
  }
  if (!parts.length) return NO_DATA('an upload-time analysis', 'Press Update insights to analyse your publishing history.');
  return reply(`${parts.join('\n')}\n${any ? 'This describes when your own past uploads did better. It does not guarantee results.' : ''}`.trim(), { sources: ['Your publishing history'], followUps: ['What should I improve next?'] });
}

function answerTraffic(ctx: AssistantContext): Reply {
  const t = ctx.traffic; if (!t || !t.current.length) return NO_DATA('traffic-source data', 'Open the Analytics page so I can load it.');
  const total = t.current.reduce((a, s) => a + s.views, 0) || 1;
  return reply(`Where views came from over the last ${t.days} days:\n${[...t.current].sort((a, b) => b.views - a.views).slice(0, 5).map((s) => `- ${srcName(s.source)}: ${n(s.views)} views (${Math.round((s.views / total) * 100)}%)`).join('\n')}`, { sources: [`YouTube Analytics traffic sources${t.fetchedAt ? `, fetched ${date(t.fetchedAt)}` : ''}`], followUps: ['Why did my views change?'] });
}

function answerSubscribers(ctx: AssistantContext): Reply {
  const c = ctx.channel; const lines = [c.subscribersHidden ? 'Your subscriber count is hidden on YouTube, so I can only report net changes.' : `You have ${c.subscribers === null ? 'an unknown number of' : n(c.subscribers)} subscribers${c.lastSyncedAt ? ` (as of ${date(c.lastSyncedAt)})` : ''}.`];
  if (ctx.daily) { const w = windows(ctx.daily, 28); lines.push(`Net change over the last 28 days: ${w.cur.net >= 0 ? '+' : ''}${n(w.cur.net)} (${w.prev.net >= 0 ? '+' : ''}${n(w.prev.net)} in the 28 days before).`); }
  return reply(lines.join('\n'), { sources: ['YouTube Data API and Analytics'] });
}

function answerVideoImprove(ctx: AssistantContext): Reply {
  const v = ctx.video; if (!v) return reply('I could not tell which video you mean.', { grounded: false });
  if (!v.analysis) return reply(`I haven't analysed "${v.title}" yet. Open the video and press Analyse (or Update insights to analyse them all), then ask me again.`, { videoId: v.id, grounded: false });
  const a = v.analysis;
  return reply(`**${v.title}** scores ${a.score}/100 for title and description quality.\n${a.suggestions.length ? `Suggestions:\n${a.suggestions.slice(0, 4).map((s) => `- ${s}`).join('\n')}` : 'I have no suggestions: the checks all pass.'}${a.missingPhrases.length ? `\nSubjects that appear in your title/tags/notes but not the description: ${a.missingPhrases.join(', ')}.` : ''}\nOnly add what is true of the video.`, { videoId: v.id, sources: ['Stored content analysis'] });
}

const HELP = `I answer questions from your own channel data. Try:\n- "Which video is performing best?"\n- "Why did my views change?" or "Why did "<video title>" slow down?"\n- "Where do my viewers come from?"\n- "What keyword opportunities do I have?"\n- "When should I upload?"\n- "What should I improve next?"\n- "How can I improve the title of <video>?"\nI only use data stored in your account, and I'll tell you when something is missing.`;

export function answer(p: Parsed, ctx: AssistantContext, videoRef: VideoRef): Reply {
  const needsVideo = p.intent === 'video_improve' || (p.intent === 'change' && videoRef.kind !== 'none');
  if (needsVideo && videoRef.kind === 'ambiguous') return reply(`That could be several videos. Which do you mean?\n${videoRef.candidates.map((c) => `- "${c.title}"`).join('\n')}`, { grounded: false, followUps: videoRef.candidates.map((c) => `${p.intent === 'video_improve' ? 'How can I improve the title of' : 'Why did'} "${c.title}"${p.intent === 'video_improve' ? '?' : ' change?'}`) });
  if (p.intent === 'video_improve' && videoRef.kind === 'none') return reply('Which video should I look at? Name it, quote its title, or say "my latest video".', { grounded: false });
  switch (p.intent) {
    case 'best_video': return answerBest(ctx);
    case 'worst_video': return answerWorst(ctx);
    case 'change': return videoRef.kind === 'found' ? answerVideoChange(ctx, p) : answerChannelChange(ctx, p);
    case 'keywords': return answerKeywords(ctx);
    case 'improvements': return answerImprove(ctx);
    case 'upload_time': return answerUpload(ctx);
    case 'traffic': return answerTraffic(ctx);
    case 'subscribers': return answerSubscribers(ctx);
    case 'video_improve': return answerVideoImprove(ctx);
    case 'capabilities': return reply(HELP, { grounded: false, followUps: ['Which video is performing best?', 'What should I improve next?'] });
    default: return reply(`I can't answer that from your stored channel data, and I won't guess.\n${HELP}`, { grounded: false });
  }
}
