# How the intelligence engine works

MAAR YT Track contains **no AI model and calls no AI API**. Every insight comes from the arithmetic, statistics and rules below,
run over data stored in your own Postgres database. Each module is a pure TypeScript file in
`supabase/functions/_shared/intelligence/` with unit tests in `tests/`, so it can be read, reused and verified on its own.

| Module | File | Needs API quota? |
|--------|------|------------------|
| Text processing | `text.ts` | no |
| Video content analysis | `video-analysis.ts` | no |
| Keyword opportunity scoring | `keywords.ts` | yes, about 102 units per new search |
| Upload-time predictor | `upload-time.ts` | no |
| Health checker / anomaly detection | `health.ts` | no |
| Learning loop | `learning.ts` | no |
| Recommendation engine | `recommendations.ts` | no |

Principle: **observations** (facts from your data) are always kept apart from **possible causes** (hypotheses, labelled as such).
Where data is too thin the engine says so instead of guessing.

## Content analysis
Title, tags, creator notes and description are reduced to content stems (stopwords removed, light stemming). Topics are 1-3 word phrases
weighted title 3, tags 2, notes 2, description 1. A 0-100 score sums transparent checks: title length and subject words, title style,
description length, title-to-description coverage, main topic in the first 150 characters, repetition/keyword stuffing,
hashtags and, when you describe the video, whether the description covers what you said. Search intent is matched from title patterns
(how-to, comparison, review, list, news, entertainment).

## Keywords
A search for the seed returns up to 50 public videos. Candidate phrases come from their titles and tags (must appear in 2+ videos).
`score = 100 x (0.35 relevance + 0.25 demand + 0.25 (1 - competition) + 0.15 channel fit)`.
- **Relevance**: overlap with the seed, co-occurrence with the seed topic, and frequency. Phrases unrelated to the seed are dropped however popular.
- **Demand signal** (estimate): view velocity (views per day since publishing) of matching videos, ranked within the sample, plus share published in the last 90 days. This is *not* search volume.
- **Competition** (estimate, higher is harder): how often the phrase is in titles, the typical subscriber count of channels using it versus yours, and the approximate size of the result set.
- **Channel fit**: how your own videos using the phrase performed relative to your median (50 if you have no history).
Confidence rises with the number of videos using the phrase. YouTube's official APIs provide no search volume; the app never shows or invents one.

## Upload times
Each video's views are ranked against the ~10 uploads nearest in time, which removes channel growth and ageing effects. Videos under 14 days old are excluded.
Averages per weekday, time-of-day block and weekday-block combination are shrunk toward 50% (prior weight 3) so one lucky upload cannot dominate.
Confidence: **high** needs 6+ uploads in a slot and z >= 2; **medium** 4+ and z >= 1.3; below that **low**; under 40 total uploads high is capped at medium;
under 15 uploads (per format) the app reports "insufficient". Shorts and long-form are analysed separately.

## Health checks
- **Channel weekly anomaly**: latest full week versus the previous 12 weeks using median and MAD (robust z-score). Flags |z| >= 2 and a 15%+ change, with a volume floor. The two newest days are excluded because YouTube revises them.
- **Video trend**: last-7-day view gain versus the 7 days before, judged against how *comparable videos* (same format) changed over the same dates, so normal post-upload decay is not flagged. Needs 5+ comparable videos and about three weeks of stored counters (collected at every sync).
- **Traffic shift**: a source whose share of views moves 15+ percentage points between periods (at least 100 views each).
- **Upload gap**: time since the last upload versus 2.5x your typical gap.
- **Weak metadata**: content-analysis score below 55.

## Recommendations and learning
`priority = 100 x impact x confidence / effort` (effort 1, 1.5, 2), scaled by your measured track record for that kind of advice (never more than +/-20%, and only after 5 measured outcomes).
Rows are deduplicated by key and updated in place; your decisions (started, done, dismissed) are never overwritten.
When you mark a video recommendation done, 14 days later the engine compares views gained in the 14 days after versus before, relative to comparable videos.
The result (improved, no clear change, declined, or not measurable) is stored and shown. It is evidence, not proof of cause.

## Known limits
- Shorts are detected by duration (60 seconds or less); the API has no Shorts flag.
- Impressions, click-through rate and retention curves are not available from the API reports used.
- Insights are recomputed when you press **Update insights**; scheduled runs arrive with Stage 5.
