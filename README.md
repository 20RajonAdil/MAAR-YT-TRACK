# MAAR YT Track

Open-source YouTube creator intelligence. MAAR YT Track connects to a creator's own channel and turns
authorised YouTube data into explained insights: channel growth, video health, keyword opportunities,
upload-time windows and prioritised recommendations.

**Core principle:** the intelligence is *model-free*. There is no OpenAI/Anthropic/Gemini dependency and no
paid AI token. Insights come from TypeScript, PostgreSQL, statistics, stored history and transparent
rules, and every conclusion should show the data behind it (and separate confirmed facts from possible causes).

## Status

Built in verified stages.

| Stage | Scope | State |
|-------|-------|-------|
| 1 | Auth (Google), database + RLS, app shell, settings | **Done** |
| 2 | YouTube OAuth (extra scopes), encrypted server-side tokens, channel + video sync, disconnect | **Done** (needs your Google credentials to run) |
| 3 | Analytics snapshots, traffic sources, geography/devices, period comparison, video detail pages | **Done** (needs your Google credentials to run) |
| 4 | Intelligence engine: keywords, video analysis, upload times, anomaly detection, recommendations, learning loop | **Done** (see [docs/INTELLIGENCE.md](docs/INTELLIGENCE.md)) |
| 5 | Model-free assistant, weekly reports, notifications, scheduled jobs | Planned |

Pages for unbuilt modules show an explicit "Planned for Stage N" state. No fake statistics are displayed.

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
