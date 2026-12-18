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

Never put the secret rows in the frontend or the repo.

## 5. Run and deploy

- Local: `npm run dev`.
- Vercel: import the repo, set the two `VITE_` variables, deploy. `vercel.json` handles SPA routing.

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
