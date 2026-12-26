# MovieMagic: cheapest legal way to buy a movie ticket in India

A discount guide, not a booking engine. It shows which seats are free for a show,
prices the seats you pick on each place that sells them, and spells out the cheapest
way to pay: discounted gift cards, card and payment-app offers, promo codes. It
takes no payments and links only to each seller's front page.

## What works

- **Cities across India**, from District's city list. Delhi NCR is one city.
- **One source of shows: District.** A page shows what is in the database at once. Run
  locally, data older than 20 minutes is refreshed in the background (`lib/live/refresh.ts`).
  **The hosted site (`VERCEL` set) never asks District itself:** it shows what the collector,
  a scheduled job on Google Cloud, stored, with its age. Up to 3 hours old is normal there.
- **Seat availability** (`GET /api/seats/<showId>`): read from District when someone opens a
  show, and kept two minutes. The hosted site asks the seat map service on Google Cloud
  (`scripts/seat-server.ts`) to do the reading, behind Vercel's CDN. If that fails, a stored map
  under an hour old is shown with its age; otherwise the visitor picks a class and a number of
  seats. It holds no seats.
- **Discounts per place** (`lib/engine/market.ts`, runs in the browser and on the server):
  District, PVR, BookMyShow and the cinema's own site, with a PVR counter as an extra option. For a gift card it states the seller,
  the face value to buy, the price, what is left to pay and whether a balance is kept.
- **Your wallet** (cards, apps, memberships) lives in one cookie. No accounts.
- **Deal solver** (`lib/engine/solver.ts`): at most one card or app offer, plus at most one
  promo, membership and points offer, plus a gift-card plan. Rules that matter:
  - a gift card pays for seats only; the booking fee and GST are paid separately;
  - a gift card is used with no other offer unless the seller's own terms allow that kind of offer
    (published terms conflict), and an offer that excludes vouchers never combines;
  - only confirmed offers (read from the bank's or platform's own site, `lib/engine/confirmed.ts`)
    reach "best", headlines and the budget filter; reported ones are listed after them, marked;
  - cashback-later sellers (Zingoy) are never priced as a discount, and a seller that answers
    403 or 429 is not asked again until the next day;
  - cashback never exceeds what you pay with that card or app; a booking fully covered by a gift card earns none;
  - offers whose value is unknowable ("up to", scratch cards), new-user offers and offers limited to
    particular screens are listed as such and never applied;
  - gift-card discounts not re-read in 14 days are not used; offers not confirmed in 14 days are
    used but carry a "last checked" warning.

## What is observed and what is not

| | |
|---|---|
| Seat price and free seats | read on District |
| Booking fee | estimated everywhere (District ₹30, PVR 14% of the price up to ₹69, Cinépolis ₹34.50 all in), shown only after login |
| Price on PVR, BookMyShow, a cinema's site | assumed equal to District's, and marked as an estimate |
| Whether BookMyShow sells a cinema | unknown: listed as unconfirmed, never used for a headline price |
| A cinema's own site (Cinepolis, MovieTime) | confirmed only if the gift-card seller says the card redeems online |

What was seen on live checkouts is in `docs/07-checkout-evidence.md`.

"From" and "you pay" on lists use the confirmed places only, with what you hold.
Cashback counts in that figure although it arrives later.

## Layout

| Path | What is there |
|---|---|
| `lib/data/` | everything the pages read (`site.ts`) and write (`writes.ts`) |
| `lib/live/` | live fetching, seat maps, locks, scheduled jobs |
| `lib/engine/` | the deal solver and the per-place pricing |
| `ingest/` | one adapter per source, and the database writer (`persist.ts`) |
| `db/` | Postgres schema and migrations (Drizzle), seed offers |
| `app/go/`, `app/api/` | outbound links, seat maps, freshness polling, cron over HTTP |

## Commands

    npm run dev                              # the site
    npm run db:migrate                       # create or upgrade the database (DATABASE_URL)
    npm run seed                             # hand-checked offers and gift cards (replaces offers!)
    npm run ingest                           # gift cards, offers, Delhi NCR today and tomorrow
    npm run ingest -- --city mumbai --days 7
    npm run ingest:bms                       # BookMyShow offers; needs a real Chrome, never scheduled
    npm run cron -- shows|offers|nightly|seats|india     # the scheduled jobs
    npm run cron -- seats                    # seat maps for coming shows: at most 60 requests, 1.5 s apart
    npm run test:engine && npm run test:stress && npm run test:live && npm run test:refresh
    npm run test:budget -- 500               # two Doomsday tickets for three people, on real data

`LIVE_FETCH=off` serves the database only; pages then never contact District.

## Schedule

Google Cloud Run (`deploy/gcp`) collects showtimes, prices and seat maps; a laptop timer
(`deploy/systemd`) reads gift card discounts once a day. Times and set-up are in
`docs/08-deploy.md`. `deploy/crontab` is a spare for running the showtime jobs at home.

District has an hourly request allowance (`ingest/budget.ts`, 1,200) shared by cron and
visitors: cron takes at most 70% of it and seat maps at most 50%. A full pass over the
10 cities is roughly 600 requests for two days. Over HTTP the same jobs are
`/api/cron/<job>` with `Authorization: Bearer $CRON_SECRET`. Results are kept in the
`job_runs` table.

The data lives in Postgres: set `DATABASE_URL` in `.env.local` (`docs/06-neon.md`,
which also says how to run `test:refresh`).

## Source behaviour

- **District** places results by coordinates and returns times and prices together.
  A refusal (403 or 429) stops all requests for 30 minutes, then 2 hours, then 12.
- **PVR** is asked for one thing, its offer list, at most once a day. It blocked this
  project's IP after a few hundred requests in a few minutes, so showtimes and prices
  are no longer read from it.
- **BookMyShow** is never asked by the site or by cron.

## Known gaps

1. **Booking fees and prices outside District are estimates** (see above). A one-time gift
   card must match the bill, so check the real total before buying one.
2. **Several card offers come from coupon sites** and were last checked in November 2026;
   PVR's own list has since dropped its ICICI offer. Verify or retire them.
3. **Gift-card facts are partly written into the code** (`ingest/gc-deals.ts`): how a card can
   be paid for, one-time or reusable, and per-booking limits are not all read from the seller.
4. **Gift-card listings** that cannot be re-read automatically drop out after 14 days.
5. **Card spend requirements** are a yes/no you tell us; we cannot check them.
6. **Monthly offer limits** count only the bookings you report.
7. **No accounts**; price reports are stored as pending and nobody reviews them yet.
