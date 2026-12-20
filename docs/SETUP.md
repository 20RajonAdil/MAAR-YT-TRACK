# Setup guide

You need: Node 18+, a [Supabase](https://supabase.com) project, a Google Cloud project, and (optionally) a Vercel account.

## 1. Supabase

1. Create a project. Note the **Project URL** and the **anon / publishable key** (Project Settings > API).
2. Apply the schema, either way:
   - SQL editor: paste `supabase/migrations/20261218000000_init_schema.sql` and run it, or
   - CLI: `npx supabase link --project-ref <ref>` then `npx supabase db push`.
3. Authentication > URL Configuration:
   - **Site URL**: your deployed URL (or `http://localhost:8080` for local development).
   - **Redirect URLs**: add `http://localhost:8080/dashboard` and `https://<your-domain>/dashboard`.

## 2. Google Cloud (sign-in)

1. Google Cloud Console > APIs & Services > **OAuth consent screen**: create an External app, add your test users.
2. **Credentials > Create OAuth client ID > Web application**.
   - Authorised redirect URI: `https://<your-project-ref>.supabase.co/auth/v1/callback`
3. Copy the Client ID and Client Secret into Supabase: Authentication > Providers > **Google** > enable and paste both.
4. YouTube access is configured in section 3 below.

## 3. YouTube connection (Stage 2)

Signing in with Google gives identity only. Reading a channel is a separate consent handled by Edge Functions.

1. Google Cloud Console > APIs & Services > Library: enable **YouTube Data API v3** and **YouTube Analytics API**.
2. OAuth consent screen > Data access (Scopes): add
   `https://www.googleapis.com/auth/youtube.readonly` and `https://www.googleapis.com/auth/yt-analytics.readonly`.
3. On the **same OAuth client** as sign-in, add a second authorised redirect URI:
   `https://<your-project-ref>.supabase.co/functions/v1/youtube-oauth-callback`
4. Set the Edge Function secrets (see the table below) and deploy:
   ```sh
   npx supabase functions deploy youtube-connect-start
   npx supabase functions deploy youtube-oauth-callback --no-verify-jwt
   npx supabase functions deploy youtube-sync
   npx supabase functions deploy youtube-disconnect
   npx supabase functions deploy analytics-sync
   npx supabase functions deploy keyword-research
   npx supabase functions deploy video-analysis
   npx supabase functions deploy intelligence-run
   npx supabase functions deploy assistant-chat
   npx supabase functions deploy weekly-report
   npx supabase functions deploy delete-account
   npx supabase functions deploy scheduled-jobs --no-verify-jwt
   ```
5. While the app is in **Testing** mode, only listed test users can connect, and Google expires refresh tokens after 7 days.
   Both scopes are *sensitive*: to let the public connect, submit the app for Google verification (privacy policy URL,
   scope justification, demo video). Plan for this early.

Quota: the Data API default is 10,000 units/day. A sync costs roughly `1 + pages + ceil(videos/50)` units
(about 45 for a 1,000-video channel). Syncs are throttled to one per channel per 10 minutes.

Known limitation: the official API has no "is a Short" flag, so videos of 60 seconds or less are labelled Short and longer
ones Long-form (livestreams are labelled Live). Shorts between 61 seconds and 3 minutes are therefore labelled Long-form.

## 4. Environment variables

| Variable | Where it goes | Secret? |
|----------|---------------|---------|
| `VITE_SUPABASE_URL` | `.env.local` and Vercel project env | No |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `.env.local` and Vercel project env | No (public key) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | `supabase secrets set ...` | **Yes** |
| `TOKEN_ENCRYPTION_KEY` (`openssl rand -base64 32`) | `supabase secrets set ...` | **Yes** |
| `OAUTH_STATE_SECRET` (`openssl rand -base64 32`) | `supabase secrets set ...` | **Yes** |
| `APP_URL` (frontend origin, no trailing slash) | `supabase secrets set ...` | No |
| `CRON_SECRET` (`openssl rand -base64 32`) | `supabase secrets set ...` and `docs/cron.sql` | **Yes** |
| `SCHEDULED_BATCH`, `KEYWORD_DAILY_LIMIT` (optional tuning) | `supabase secrets set ...` | No |

Never put the secret rows in the frontend or the repo.

## 5. Run and deploy

- Local: `npm run dev`.
- Vercel: import the repo, set the two `VITE_` variables, deploy. `vercel.json` handles SPA routing.

## Assistant, reports, notifications and scheduled jobs (Stage 5)

- Apply `20261220000000_assistant_reports_jobs.sql` and deploy the four new functions (above).
- **Assistant**: `assistant-chat` recognises the question with rules, loads only the stored data that question needs, and fills answer templates.
  It makes no external calls and uses no language model. Answers cite their data source and say plainly when data is missing. Limit: 60 questions per user per hour.
- **Weekly reports** cover the last full Monday-Sunday (UTC). Build one on demand from the Reports page, or let the scheduler do it.
  Sections without data say so instead of being filled in. Traffic sources use the stored 7-day window ending within 3 days after the report week.
- **Notifications** appear under the bell for serious health findings, surges, new high-priority recommendations, ready reports and revoked connections. Each has a dedupe key, so an ongoing issue notifies at most once a week.
- **Scheduled jobs** (optional but recommended): set `CRON_SECRET`, then run `docs/cron.sql` once in the SQL editor (fill in the two placeholders).
  - `refresh` (hourly): channels not synced in 20 hours get a sync, analytics fetch and intelligence run, oldest first, `SCHEDULED_BATCH` at a time, stopping at once if the YouTube quota is hit.
  - `weekly` (Mon/Tue, hourly): builds any missing report for last week.
  - `maintenance` (daily): data retention. Video counters 120 days, analytics and traffic 400 days, assessments and keyword history 365 days, read notifications 90 days, chat messages 180 days.
- **Account deletion** (Settings): revokes Google access and deletes the account; every table cascades from the user.

## Verify Stage 5

1. **Assistant**: ask "Which video is performing best?" and "Why did my views change?". Answers quote real numbers and name their source. Ask something unrelated: it declines instead of guessing.
2. **Reports** > *Generate last week's report*: sections without data say so.
3. **Notifications**: after *Update insights* a bell badge may appear. Clicking an item opens the relevant page.
4. **Scheduled jobs**: `select * from cron.job;` shows three jobs. After an hour, `select * from cron.job_run_details order by start_time desc limit 5;` shows successful runs, and `last_synced_at` moves forward.
5. **Settings** > *Delete my account* requires typing DELETE (use a throwaway account to test).

## Intelligence engine (Stage 4)

- Apply `20261219000000_intelligence.sql` and deploy the three new functions (above). No new secrets are required.
- Optional secret `KEYWORD_DAILY_LIMIT` (default 5): new keyword searches per user per day. Each costs about 102 units of your shared 10,000/day YouTube quota
  (`search.list` is 100 units). Repeating a seed within 24 hours is served from the database.
- Trend detection needs stored view counters: sync the channel on several different days (the app records one counter snapshot per video per day).
- How every score and threshold works: see [INTELLIGENCE.md](INTELLIGENCE.md).

## Verify Stage 4

1. Open any video: **Content analysis** > *Analyse this video*. You get a 0-100 score, the topics it detected and specific, explained suggestions. Add a note about what the video contains and re-analyse.
2. **Keywords**: research a topic from your niche. Candidates show a score, a confidence label and "Show the working". A second search of the same seed within 24 hours uses no quota.
3. **Recommendations** > *Update insights*: a prioritised list appears. Mark one done; after 14 days of stored history the outcome is measured.
4. **Upload Times**: with fewer than 15 videos of a format it says so rather than guessing.
5. **Video Health**: with little history it lists the checks that could not run yet instead of inventing problems.

## Analytics (Stage 3)

- Apply the new migration (`supabase db push`, or run `20261218120000_analytics_cache_keys.sql` in the SQL editor) and deploy `analytics-sync` (see above).
- Reports come from the YouTube Analytics API using the `yt-analytics.readonly` scope granted at connection time.
- **Caching and quota:** each report is stored in Postgres. Recent data is re-fetched at most every 6 hours; data from a period that
  has fully settled (4+ days old when fetched) is never fetched again. Opening the Analytics page the second time costs no API calls.
  A first visit makes about 6 report calls for the channel and 3 for a single video.
- **Reporting windows** end *yesterday (UTC)*. YouTube analytics lag by 1-2 days and recent days can be revised, and the app says so.
- **Not available:** impressions and click-through rate are not exposed by the YouTube Analytics API v2 reports used here, so they are
  not shown (and never estimated). Audience retention curves are also not included yet.
- "Notable changes" are deterministic rules, not guesses: a *surge* is a day with at least 2x the trailing 14-day mean, at least mean + 3 standard
  deviations, and at least 20 views. Percentage changes on small numbers are flagged "low volume".

## Verify Stage 3

1. Open **Analytics**: after a few seconds you see KPIs with change vs the previous period, a chart with a dashed previous-period line, traffic sources, countries and devices.
2. Switch 7 / 28 / 90 days. Reload the page: it loads instantly (served from the database, no new API calls).
3. In Supabase, `analytics_snapshots` and `traffic_source_reports` contain your rows, and `fetched_at` does not change on reload within 6 hours.
4. Open any video from **My Videos**: the detail page shows its own history and traffic sources.
5. Dashboard shows a "Last 28 days" summary.

## Verify Stage 2

1. Settings > **Connect YouTube**, approve both permissions on Google's screen.
2. You return to Settings; videos import automatically. My Videos shows thumbnails, types and view counts.
3. Dashboard shows subscribers, views and video count. **Sync now** twice in a row: the second reports it is throttled.
4. In the table editor, `youtube_oauth_tokens` values start with `v1.` (encrypted); no plaintext token appears anywhere.
5. Untick the analytics permission on the consent screen and reconnect: the channel shows "No analytics access".
6. **Disconnect**: the channel and its videos disappear and the app disappears from myaccount.google.com/permissions.

## Verify Stage 1

1. Open the app, click **Continue with Google**, and you land on `/dashboard`.
2. In Supabase > Table editor, `profiles` has a row for you (created by a trigger).
3. Settings: edit your display name and save.
4. With a second Google account, confirm you cannot see the first account's rows (RLS).
