# Deploying on Vercel

## 1. Import

Vercel → Add New → Project → import `rajputshivam2324/moviemagic`. Keep the detected
Next.js settings. Before pressing Deploy, add these environment variables:

| Name | Value | Needed |
|---|---|---|
| `DATABASE_URL` | the Neon **pooled** connection string | yes |
| `CRON_SECRET` | any long random text (`openssl rand -hex 32`) | yes, or the scheduled jobs are refused |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | from Clerk | no; without them the site has no sign-in |

They are the same names as in `.env.local`, which is never committed. After changing one, redeploy.

## 2. Bots

The code already refuses AI crawlers, SEO crawlers and scripts (`lib/bots.ts`), and lets only
our own pages call `/api`. Search engines and link previews are allowed. That works by name, and a
bot can lie about its name, so also switch on Vercel's own check, which is free:

1. Project → Firewall → Rules → Bot Management.
2. Bot Protection → **Challenge**. AI Bots → **Deny**.
3. Review Changes → Publish.

Google and other verified crawlers are not challenged. Afterwards check in Firewall that the
`/api/cron/...` calls from cron-job.org still get through; if not, add a rule that bypasses that path.

## 3. Scheduled jobs (cron-job.org)

Create one cron job per row, time zone Asia/Kolkata:

| URL | When |
|---|---|
| `https://moviemagic-eta.vercel.app/api/cron/offers` | 06:30, 12:30, 17:30 |
| `https://moviemagic-eta.vercel.app/api/cron/shows` | 07:00 to 23:00, every 2 hours |
| `https://moviemagic-eta.vercel.app/api/cron/nightly` | 01:35, 02:35, 03:35 |

In each job's advanced settings add the header `Authorization` with the value
`Bearer <CRON_SECRET>`. The answer is `202 {"started":"..."}` at once: cron-job.org hangs up
after 30 seconds, so the work goes on after the reply. A 401 means the header is wrong. Whether
the work itself succeeded is in the `job_runs` table and in Vercel's logs.

**Known limit, seen 25 Dec 2026:** run from Vercel, the offers job was refused (HTTP 403) by PVR,
Woohoo, Gyftr, Magicpin and Dealzy; only Hubble and 16Arena answered. If District refuses as well
(a `district@vercel:blocked` row in `fetch_state`), `shows` and `nightly` do nothing there either.
Those sites do answer a home connection, so `deploy/crontab` on a home computer is what keeps the
data fresh; it writes to the same database, and refusals are tracked separately for each. Do not
route around a refusal: ask the site for access instead.

## 4. Check after the first deploy

- Open a show page and see that the seat map loads. District may refuse Vercel's servers even
  though it accepts a home connection. If so, change `regions` in `vercel.json` from `sin1`
  (Singapore, next to the database) to `bom1` (Mumbai) and deploy again.
- Press "Test run" on the offers job at cron-job.org, then look at Vercel's log.

## Plan

Vercel's free Hobby plan is for personal, non-commercial use only. A site that earns money,
for example from ads, needs the Pro plan.
