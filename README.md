# MAAR YT Track

Open-source YouTube creator intelligence. MAAR YT Track connects to a creator's own channel and turns
authorised YouTube data into explained insights: channel growth, video health, keyword opportunities,
upload-time windows and prioritised recommendations.

**Core principle:** the intelligence is *model-free*. There is no OpenAI/Anthropic/Gemini dependency and no
paid AI token. Insights come from TypeScript, PostgreSQL, statistics, stored history and transparent
rules, and every conclusion should show the data behind it (and separate confirmed facts from possible causes).

## What it does

- **Sign in with Google**, connect your channel with a separate, read-only, revocable YouTube permission.
- **Dashboard, My Videos, Analytics**: growth, traffic sources, countries, devices, period comparisons, surge detection. Shorts and long-form are kept apart.
- **Video content analysis**: scores titles and descriptions, finds what a video is about and what is missing, without encouraging keyword stuffing.
- **Keyword research**: relevance, demand signal, competition and channel fit, with every number labelled as API data or an estimate.
- **Upload-time predictor**: best historical slots per format, with confidence that depends on how much data exists.
- **Video health**: robust statistics and peer comparison, so normal fluctuation is not flagged. Observations and possible causes are kept separate.
- **Recommendations**: ranked by impact, confidence and effort; the app measures what happened after you act and learns which advice works for you.
- **Assistant**: ask about your channel in plain language. Rule-based, answers only from stored data.
- **Weekly reports, notifications, scheduled refreshes, data retention, account deletion.**

## Status

All five build stages are complete. Each was verified with type-checking, linting, unit tests and a production build.
The only thing that cannot be verified without your own credentials is the live connection to Google and YouTube.

| Stage | Scope |
|-------|-------|
| 1 | Google auth, database with Row Level Security, app shell, settings |
| 2 | YouTube OAuth, encrypted server-side tokens, channel and video sync, disconnect |
| 3 | Analytics snapshots, traffic sources, geography and devices, comparisons, video pages |
| 4 | Intelligence engine (see [docs/INTELLIGENCE.md](docs/INTELLIGENCE.md)) |
| 5 | Assistant, weekly reports, notifications, scheduled jobs, retention, account deletion |

## Known limitations

- YouTube provides no search volume, impressions or click-through rate through the official APIs used here, so none are shown or invented.
- Shorts are identified by duration (60 seconds or less); the API has no Shorts flag.
- Trend detection needs about three weeks of stored view counters and a handful of comparable videos, so a newly connected channel shows fewer insights at first.
- Public use of the YouTube scopes requires Google's OAuth verification; until then only listed test users can connect.
- Keyword research costs about 100 units of the shared 10,000-unit daily YouTube quota per new search, so it is rate limited.

## Stack

React 18 + TypeScript + Vite, Tailwind + shadcn/ui, TanStack Query, Recharts, Supabase (Auth, Postgres, Edge Functions),
Vercel hosting, Google OAuth, YouTube Data API v3 and YouTube Analytics API.

## Quick start

```sh
git clone https://github.com/20RajonAdil/MAAR-YT-TRACK.git
cd MAAR-YT-TRACK
npm install
cp .env.example .env.local      # fill in your own Supabase URL + publishable key
npm run dev                     # http://localhost:8080
```

Full Supabase and Google Cloud setup: see [docs/SETUP.md](docs/SETUP.md).

## Scripts

`npm run dev` · `npm run build` · `npm run typecheck` · `npm run lint` · `npm test`

Edge Functions are type-checked with Deno: `cd supabase/functions && deno check */index.ts`.

## Security model

- Row Level Security is enabled on every table; users can only read their own rows.
- Backend-written tables (channels, videos, analytics, ...) are read-only to users; writes use the service role in Edge Functions.
- `youtube_oauth_tokens` has RLS on and **no** policies, so it is unreachable from the browser. Tokens are encrypted before storage (Stage 2).
- Signing in with Google requests identity scopes only. YouTube access is a separate, revocable consent.
- Only the publishable/anon key is used in the frontend. Never commit `.env*` files (see `.gitignore`).

## Data honesty

YouTube does not expose search-volume data via official APIs. MAAR YT Track will never invent it;
estimates are labelled as estimates and API-provided figures are labelled as such.

## License

MIT, see [LICENSE](LICENSE).
