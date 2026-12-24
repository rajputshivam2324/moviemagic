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
`/api/cron/...` calls still get through; if not, add a rule that bypasses that path.

## 3. Scheduled jobs

`vercel.json` holds them. The free plan runs each entry at most once a day, at some moment
within the stated hour, so the same job is listed at several hours. Times are UTC:

| Job | IST, within the hour after |
|---|---|
| shows | 06:30, 09:30, 12:30, 15:30, 18:30, 21:30 |
| offers | 06:30, 12:30, 17:30 |
| nightly | 01:30, 02:30, 03:30 |

A visit also refreshes old data, so a missed run is not visible for long. `deploy/crontab` runs
the same jobs from your own computer into the same database; use it for hourly runs, or
remove it with `crontab -r` once the site is live. Locks stop the two from doubling up.

## 4. Check after the first deploy

- Open a show page and see that the seat map loads. District may refuse Vercel's servers even
  though it accepts a home connection. If so, change `regions` in `vercel.json` from `sin1`
  (Singapore, next to the database) to `bom1` (Mumbai) and deploy again.
- Project → Cron Jobs → Run on "offers", then look at its log.

## Plan

Vercel's free Hobby plan is for personal, non-commercial use only. A site that earns money,
for example from ads, needs the Pro plan.
