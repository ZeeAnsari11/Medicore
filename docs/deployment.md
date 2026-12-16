# Deployment (Vercel + Vercel + MongoDB Atlas, all free tier)

Two Vercel projects deploy from this repo, both on the `production` branch:

| Project | Root directory | What it is |
|---|---|---|
| `medicore-web` | `apps/web` | Next.js frontend |
| `medicore-api` | `apps/api` | NestJS API running as a Vercel function (`api/index.js` -> `dist/serverless.js`) |

Both set "Include source files outside of the Root Directory" and run `pnpm turbo run build --filter=<app>...`
(see each app's `vercel.json`); shared packages compile to gitignored `dist/` folders and turbo builds them first.

## MongoDB Atlas
- A replica set (the API needs transactions). The database is `medicore_pharmax`, restored from a `mongodump`
  of the local database; the local database is the original and is never written by the deployment.
- Network Access allows `0.0.0.0/0` (Vercel has no static IPs), so use a strong database password and a user
  limited to this database where possible.
- Atlas M0 has no automatic backups: take `mongodump`s regularly.

## Environment variables
`medicore-api` (Production and Preview):
- `MONGO_URI`: the Atlas `mongodb+srv://` URI including the database name.
- `JWT_SECRET`: a strong secret; production refuses to start with a default one.
- `CLIENT_URL`: the web app's public origin, no trailing slash (CORS allow-list).
- Do not set `PLATFORM_ADMIN_*`: the boot seeder only creates a platform admin when none exists.

`medicore-web`:
- `NEXT_PUBLIC_API_URL`: the API's public URL plus `/api`. It is inlined at build time, so redeploy after changing it.

## Serverless behaviour (`process.env.VERCEL`)
- Realtime change streams are off and `GET /api/realtime/stream` answers 501. The web hook stops reconnecting on
  501 and polls every 15 s; the Android app only polls.
- `medicore-api` sets `"fluid": true` (Fluid compute): one warm instance serves many concurrent requests, so far fewer
  cold starts and Mongo connections. Keep the function region next to the Atlas cluster (Settings -> Functions).
- CORS answers preflights with `maxAge: 7200`, so browsers skip the OPTIONS round trip for two hours.
- The Mongo pool is capped at 10 per instance and `autoIndex` is off (indexes already exist in the database; run an
  index migration script when a schema's indexes change).
- Functions time out at 60 s. The first request after idle takes about 20 s (cold start); an uptime monitor hitting
  `/api/health` every 5 minutes keeps an instance warm.
- `uuid` is pinned to 11.x because 12+ is ESM-only and cannot be `require()`d by the CommonJS build on Vercel.

## Deploy flow
1. Work on a local branch and push it to GitHub.
2. Merge it into the `production` branch (a fast-forward push, `git push origin HEAD:production`, is enough).
3. Vercel's GitHub integration deploys `production` to production for both projects. Other branches only get
   protected preview URLs.

`production` must stay the Production Branch in both Vercel projects (Settings -> Environments -> Production ->
Branch Tracking). There is no Vercel CLI link: deploying means updating `production`.
