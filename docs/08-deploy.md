# Deploying on Vercel

## 1. Import

Vercel → Add New → Project → import `rajputshivam2324/moviemagic`. Keep the detected
Next.js settings. Before pressing Deploy, add these environment variables:

| Name | Value | Needed |
|---|---|---|
| `DATABASE_URL` | the Neon **pooled** connection string | yes |
| `CRON_SECRET` | any long random text (`openssl rand -hex 32`) | only for `/api/cron` |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | from Clerk | no; without them the site has no sign-in |

They are the same names as in `.env.local`, which is never committed. After changing one, redeploy.

## 2. Bots

The code already refuses AI crawlers, SEO crawlers and scripts (`lib/bots.ts`), and lets only
our own pages call `/api`. Search engines and link previews are allowed. That works by name, and a
bot can lie about its name, so also switch on Vercel's own check, which is free:

1. Project → Firewall → Rules → Bot Management.
2. Bot Protection → **Challenge**. AI Bots → **Deny**.
3. Review Changes → Publish.

Google and other verified crawlers are not challenged.

## 3. Who collects the data

The live site on Vercel never asks District itself (District refuses Vercel's servers). When someone
opens a show, its seat map comes from the first of these that has one:

1. Vercel's CDN, which keeps a fresh map for a minute;
2. the database, if it was read in the last two minutes;
3. the seat map service on Google Cloud, which reads it from District, at most 600 maps an hour;
4. a stored map up to an hour old, shown with its age. After that: choose a seat class.

Everything else is read from the database. Two collectors write to the same Neon database:

| Collector | Job | When (IST) |
|---|---|---|
| Google Cloud Run, Mumbai | `shows`: showtimes and prices, 10 cities, today and tomorrow | hourly, 07:00 to 23:00 |
| | `moviemagic-seat-maps`, a service: one show's seat map | when a visitor opens the show |
| | `seats`: up to 60 maps for popular films, a reserve if the service cannot answer | :10, 08:00 to 22:59 |
| | `nightly`: city list, all 7 days, clean-up | 01:35, 02:35, 03:35 |
| | `india`: every other city (about 740), today and tomorrow, once a day each | :12 past each hour, except 01:00 to 03:59 |
| Your laptop (`deploy/systemd`) | `offers`: gift card discounts, PVR's offer list | once a day, or when it is next on |

Gift cards stay on the laptop because Woohoo and others refuse cloud servers.
If a site refuses a collector (HTTP 403 or 429), that collector leaves it alone for 30 minutes,
then 2 hours, then 12. Do not route around a refusal with proxies or changing addresses.

### Google Cloud

    PROJECT=<project id> bash deploy/gcp/deploy.sh

Run it again after changing job code. It needs, once: the Run, Artifact Registry, Secret Manager and
Cloud Scheduler services; a Docker repository `moviemagic` in `asia-south1`; the secret
`moviemagic-database-url` and `moviemagic-cron-secret` (the same `CRON_SECRET` as on Vercel); and the service accounts `moviemagic-collector` (may read that one
secret) and `moviemagic-scheduler` (may start these jobs). Google gives three schedules free per
billing account; the fourth costs about $0.10 a month.

`india` costs about 15 requests a city, 11,000 a day. It stops at 75% of District's hourly
allowance (`ingest/budget.ts`), and the next run carries on with the cities unasked for longest.

    gcloud run jobs execute moviemagic-shows --region asia-south1 --wait     # run one now
    gcloud scheduler jobs pause moviemagic-seats --location asia-south1      # stop one

If the Neon password changes, add a new version of the secret and change `DATABASE_URL` on Vercel
and in `.env.local`.

### Laptop

    cp deploy/systemd/* ~/.config/systemd/user/
    systemctl --user daemon-reload && systemctl --user enable --now moviemagic-giftcards.timer
    journalctl --user -u moviemagic-giftcards      # how it went

`deploy/crontab` is the old way of running `shows` and `nightly` at home: a spare, not installed.
`/api/cron/<job>` still exists for clean-up over HTTP and needs `Authorization: Bearer <CRON_SECRET>`.

## 4. Is it healthy?

    select job, to_timestamp(started_at/1000), ok, left(summary, 200) from job_runs order by id desc limit 10;
    select * from fetch_state where key like '%blocked';

## Plan

Vercel's free Hobby plan is for personal, non-commercial use only. A site that earns money,
for example from ads, needs the Pro plan.
