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
4. Stage 2 will also enable the **YouTube Data API v3** and **YouTube Analytics API** and add YouTube scopes
   (these are sensitive scopes that require Google verification before public launch).

## 3. Environment variables

| Variable | Where it goes | Secret? |
|----------|---------------|---------|
| `VITE_SUPABASE_URL` | `.env.local` and Vercel project env | No |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `.env.local` and Vercel project env | No (public key) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `TOKEN_ENCRYPTION_KEY` (Stage 2) | `supabase secrets set ...` (Edge Functions) | **Yes. Never in the frontend or the repo** |

## 4. Run and deploy

- Local: `npm run dev`.
- Vercel: import the repo, set the two `VITE_` variables, deploy. `vercel.json` handles SPA routing.

## Verify Stage 1

1. Open the app, click **Continue with Google**, and you land on `/dashboard`.
2. In Supabase > Table editor, `profiles` has a row for you (created by a trigger).
3. Settings: edit your display name and save.
4. With a second Google account, confirm you cannot see the first account's rows (RLS).
