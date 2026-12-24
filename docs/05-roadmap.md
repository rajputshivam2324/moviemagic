# 05 — Roadmap

## Phase 0 — Sources organized ✅ (this commit)

- Source map, discount taxonomy, data model, engine spec, seed catalogs (`data/*.yaml`).
- ~45 real offers catalogued from primary sources (BMS offers page parsed 2026-11-12).

## Phase 1 — Listing ingestion (week 1–2)

**Goal:** one command → all showtimes + prices + fees for a city, per platform.

1. `src/ingest/city_registry.py` — top 6 cities: Bengaluru, Mumbai, Delhi-NCR, Hyderabad, Pune, Chennai.
2. Pick **2 platforms for MVP**: **BookMyShow** (largest) + **PVR direct** (fee-free + own offers).
   Add **District** third (fee promos + first-user offers).
3. Find internal JSON endpoints (network tab) → write per-platform parser:
   `bms.py`, `pvr.py`, `district.py` — output normalized `Listing` rows.
4. Entity resolution: cinema fuzzy-match (chain+mall+city), movie match (title+lang+format).
5. Store: Postgres/SQLite + `price_points` history from day one (our unique dataset).

**Definition of done:** `moviemagic ingest --city bengaluru --date tomorrow` prints a unified
showtime table with per-platform prices and fees.

## Phase 2 — Offer layer (week 2–3)

1. Cron parse: BMS `/offers` (daily), PVR `/offers` (daily), INOX, Paytm offer pages (weekly).
2. T&C extraction: each offer's detail page → structured fields (caps, frequency, days, exclusions).
   LLM-assisted extraction with a **human review queue** — offers are nuanced; correctness > automation.
3. Gift-card price feeds: CRED/Woohoo/VoucherMart scraping (TTL 1–6h — flash stock).
4. Community discovery feed: r/CreditCardsIndia + desidime → `confidence: unverified` inbox.

**Definition of done:** `moviemagic offers --platform bms` lists catalogued offers with caps and T&C links.

## Phase 3 — Path engine (week 3–4)

1. Instrument onboarding UI: "Which cards do you have?" (product-name picker from our catalog —
   this also auto-loads their offers), wallets, UPI apps, GC balances, memberships, one-shots.
2. Solver per docs/03 (brute-force stacks, ≤ ~50 combos per query — instant).
3. Rank + render steps + tradeoffs + baseline ("you save ₹X").

**Definition of done:** pick any show → ranked paths with exact math, every number explainable.

## Phase 4 — App (week 4–6)

1. Search: city → movie → date → seats → **ranked paths**.
2. Execute: deep links per step (buy GC → open platform → book).
3. **Receipt loop**: after booking, one-tap "was the final price ₹X?" → confidence feedback.
4. Alerts: price drops, expiring entitlements, CRED GC stock for user's favorite chain, new offers
   matching held instruments.

## Phase 5 — Growth

- City expansion via per-city cinema registry; long-tail chains.
- **B2B/API**: deal creators, card-benefit newsletters, banks' benefit portals.
- Affiliate partnerships (CashKaro-style feeds) as a revenue rail that doesn't touch the user price.
- Partner pitch to BMS/PVR/District with traffic data (the Skyscanner endgame: become the rail they can't ignore).

## MVP cut (what we deliberately skip first)

| Skip | Why | When |
|---|---|---|
| Holding or booking seats | We route, we don't hold seats (availability is shown: user decision, 2026-12-24) | Never (maybe premium later) |
| More than 3 platforms | 80% of coverage in 3 | Phase 5 |
| Auto T&C parsing without review | One wrong cap destroys trust | Review queue forever |
| Coupons of unknown provenance | Junk, kills credibility | Never |
| Multi-account promo farming | Fraud + ToS | Never |
| Payments in-app | We route; platforms settle | Never (affiliate is the revenue) |
