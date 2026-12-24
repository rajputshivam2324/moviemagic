# 01 — Source Map

Every source of truth for moviemagic, organized in 5 tiers.
Tier 0–1 is where **listings & first-party offers** live. Tier 2 is where **discount instruments are acquired**.
Tier 3 is **discovery signal**. Tier 4 is **ground-truth verification**.

---

## The domain fact that makes this product possible

**The base ticket price for the same seat class in the same show is nearly identical across platforms** —
exhibitors set it. Differences come from:

- platform convenience fee (BMS/Paytm charge; District & PVR direct often cheaper/free)
- offer stacks attached to the *payment instrument*, not the show
- gift cards bought at a discount outside the booking flow

So the comparison problem is small and computable: same show, ~5 platforms, ~200 offers, ~10 instrument types.
This is why "Skyscanner for tickets" is buildable.

---

## Tier 0 — Listing surfaces (showtimes, seat-class prices, fees, availability)

| # | Platform | Coverage | Fees | Access | Notes |
|---|---|---|---|---|---|
| T0.1 | **BookMyShow** (in.bookmyshow.com) | ~national leader, ~3× District in hosted theatres | ₹20–90/ticket, 7–16%, GST on top | Web HTML+JSON behind pages; **no official API**; unofficial scrapers exist (e.g. `bms-mcp` on Glama) | Also sells BMS Gift Cards + corporate vouchers (`/voucher`) |
| T0.2 | **District by Zomato** (district.in) | #2 and closing the gap fast | Often fee-free / lower | Web + app | Aggressive promos: first-booking ₹200 off, rewards %, BOGO passes |
| T0.3 | **Paytm Movies / TicketNew** | National + strong South | Similar to BMS | Web + app | Frequent UPI/RuPay cashback promos |
| T0.4 | **PVR INOX direct** (pvrcinemas.com, app) | ~1,700 screens | Own structure, often lower | Web + app | Own offers page + PVR Priv + PVR Passport subscription |
| T0.5 | **INOX direct** (inoxmovies.com) | Overlaps PVR post-merger | Own | Web + app | INOX club loyalty |
| T0.6 | **Cinépolis India** | Large tier-2/3 presence | Own | Web + app | Popular gift-card target (28% off seen on CRED) |
| T0.7 | **MovieMax, Asian Cinemas, Prasads, Miraj, Carnival, Mukta A2, City Pride, regional chains** | City-specific | Own | Web/app, some weak digital | Build a per-city cinema registry; many list on BMS *and* direct |
| T0.8 | **Google Search showtimes** | Universal | — | Scrapable | Good discovery/normalization layer for movie + city entity matching |

**Access method:** no public APIs anywhere (confirmed: BMS has none). Strategy per platform:
1. Find the internal JSON endpoints the web app calls (Network tab) — parse those, not rendered HTML.
2. Cache aggressively (see freshness matrix below). We're a **price router**; seat availability is shown only as described in the guardrails.
3. Politeness: identify UA, rate-limit per city, cache TTLs, off-peak crawls, respect robots.txt.
4. Long-term: partner/affiliate APIs (BMS runs an affiliate program; CashKaro-style feeds exist).

---

## Tier 1 — First-party offer surfaces (machine-parsable offer pages)

These pages are **structured and stable**. They are our offer-catalog backbone.

| # | Source | What it gives | Shape |
|---|---|---|---|
| T1.1 | **BMS `/offers`** (in.bookmyshow.com/offers) | ~50 card offers, categorized: Credit Card / Debit Card / BookMyShow / UPI / Cinema / Wallet / Pay Later | Card grid: logo, card name, one-line rule, "View details" → full T&C page (caps, frequency, days, processing fee). **Parsed 2026-11-12; ~50 offers catalogued into `data/offers.yaml`** |
| T1.2 | **PVR `/offers`** (pvrcinemas.com/offers) | Axis Delight debit 50% up to ₹250, Axis BOGO debit cards, Kotak PVR-INX card 5% tickets + 20% F&B, UPI ₹75/₹50 cashback offers — with **valid-till dates visible** | Offer cards with end dates |
| T1.3 | **INOX offers page** | INOX-side card + loyalty offers | Offer cards |
| T1.4 | **Paytm offer pages** (`paytm.com/offer/...`) | 5% cashback up to ₹100 codes, fee-waiver offers (50% up to ₹150 on 2+ tickets), UPI+RuPay ₹300 cashback T&Cs | Long T&C pages — rule-extractable |
| T1.5 | **District promo surfaces** | First-booking ₹200 (seen as code FILM200), 10% rewards, BOGO "pass" offers (1 free ticket per txn on 3 bookings) | App-centric; partially on web; coupons listed by aggregators but **verify in-app before serving** |
| T1.6 | **Bank benefit portals** | HDFC SmartBuy, ICICI offers page, Axis Grab Deals, Amex benefits (structured PDFs incl. BOGO up to ₹500 PVR INOX, 1 discounted txn/card/month) | Per-bank parse; weekly cadence |

**Key detail found on T1.1:** BMS charges a **separate processing fee to redeem offers** — the engine must
add it to the path cost (it's small but can flip rankings on cheap tickets).

---

## Tier 2 — Discount-ecosystem sources (where discount instruments are bought)

### 2A. Discounted gift cards (the single biggest lever)

| # | Vendor | Observed discounts (2026-11-12) | Notes |
|---|---|---|---|
| T2.1 | **CRED store** | Cinépolis **28% off**, PVR **19–25% off** | Flash inventory, sometimes needs coins; card paying for the GC still earns its own reward points → **double dip** |
| T2.2 | **Woohoo** | PVR **10%**, District **4%**, BMS ~4% | Reliable stock, wider catalog |
| T2.3 | **VoucherMart** | ₹1,000 PVR for ₹840 (**16%**) | Indie vendor |
| T2.4 | **Zingoy / CardBud / Telegram resale** | PVR GCs resold near/under face value | Secondary market: expiry + fraud risk → flag in UI, cap exposure |
| T2.5 | **Amazon Pay gift-card store** | Occasional cashback/discount events; GC payment earns Amazon Pay ICICI 5% if user has it | |
| T2.6 | **BMS corporate vouchers** (`in.bookmyshow.com/voucher`) | Volume pricing | B2B seed for later |

Engine treats a discounted GC as a **payment-route with a discount rate** (see 03-data-model).

### 2B. Cashback / affiliate rails (stackable because they run on different rails)

| # | Source | Notes |
|---|---|---|
| T2.7 | **CashKaro / EarnKaro / PaisaWapas** | % cashback on BMS bookings via affiliate links; stacks with in-app offers; payout delayed → "deferred savings" bucket |
| T2.8 | **GrabOn / DesiDime / coupon aggregators** | Also function as an **offer-discovery feed** — their deal pages are updated daily and catch app-only promos we'd miss |
| T2.9 | **Wallets on BMS** | PayZapp (HDFC, 25% cashback seen), Mobikwik, Freecharge, Amazon Pay, Ola Money, Pockets |
| T2.10 | **UPI rails** | Paytm UPI + RuPay CC: up to ₹300 cashback (till 31 May 2026 per BMS page); PVR UPI ₹75 flat; SBI RuPay × Paytm UPI ₹250×2 vouchers |

### 2C. Loyalty / subscription instruments

| # | Instrument | Value math |
|---|---|---|
| T2.11 | **PVR Passport** (~₹349/mo, 4 movies Mon–Thu) | ₹87/movie amortized — beats everything *if* user watches 4 weekday movies |
| T2.12 | **PVR Priv / INOX club** | Points, birthday ticket, member pricing |
| T2.13 | **Co-branded cards with monthly entitlements** | SBI Elite: 2 free tickets/mo (₹500); Reliance SBI Prime: 1/mo (₹250); AURUM: 4 tickets or ₹1,000/mo; Kotak League Platinum: 4 PVR tickets per ₹1.25L spend/6mo; RBL PLAY: ₹500/mo + ₹100 F&B |
| T2.14 | **Corporate vouchers** (Sodexo/Edenred-style movie vouchers, HR benefits) | User-declared instrument |

---

## Tier 3 — Community intel (discovery signal, never served unverified)

| # | Source | Value | Examples caught in today's research |
|---|---|---|---|
| T3.1 | **r/CreditCardsIndia, r/delhi, desidime forums** | The "catches" and real-world failure modes | District 1+1 pass mechanics (1 free ticket per txn, 3 txns), CRED GC step-by-step |
| T3.2 | **Deal creators (IG/YT/Telegram)** | Fast signal on new promos | "Federal Bank CC+debit BOGO across BMS/PVR/District", "Paytm+RuPay stacks" |
| T3.3 | **CardPointers-style card-benefit DBs / PaisaBazaar** | Structured card benefit lists for the instrument onboarding flow | Entertainment-card roundups |

**Rule:** anything found here enters the catalog as `confidence: unverified` and must be confirmed on a
Tier-1 page or via a Tier-4 receipt before we rank it top-3 in the UI.

---

## Tier 4 — Ground-truth verification (our moat)

| # | Mechanism | What it produces |
|---|---|---|
| T4.1 | **User receipt reports** (screenshot of final checkout → OCR → confirm predicted vs actual) | Per-(offer × platform × city) accuracy scores; auto-flag stale offers |
| T4.2 | **Price-delta telemetry** | Users implicitly confirm price differences when they click through |
| T4.3 | **Price history** | Nobody tracks movie-ticket price history today — this becomes our unique dataset (book-now vs wait signals, demand pricing detection) |

---

## Freshness matrix (crawl cadence)

| Data | TTL | Why |
|---|---|---|
| City → movie list | 6h | Slow-moving |
| Movie → cinema → showtimes (D0/D1) | 10–15 min | Sellouts, added shows |
| Seat-class prices + fees | 10 min (same session), re-check on deep-link | Occasional dynamic pricing |
| BMS/PVR/INOX offer pages | 24h (+ on-demand recheck on cache miss) | New bank deals appear weekly |
| Offer T&C detail pages | 7d | Slow-moving, but caps/frequency change |
| CRED/Woohoo GC inventory | 1–6h | **Flash stock — sellouts are the norm** |
| Bank portals / community | weekly / continuous | Discovery only |

---

## Legal & ToS guardrails

1. **No public APIs exist** — scraping is the only ingest route today. Do it politely; route value back to the platforms (we send them bookers, like Skyscanner sends airlines).
2. **We never store card numbers or credentials.** Instruments are *product names* the user self-selects.
3. **First-user promos:** the app asks "do you qualify?" — we never engineer qualification (multi-account farming = fraud + ToS breach).
4. **Gift-card resale:** label secondary-market vendors clearly; show expiry; recommend primary vendors first.
5. **Seat availability, decided by the user on 2026-12-24** (this replaces "no republishing seat maps"): the show page shows which seats are free, read from District only when a visitor opens that show, kept 60 seconds, capped at half of the hourly allowance. No seats are held, and no other content is republished. We link only to each seller's front page, never to a booking deep link.
6. Partner path: once we have traffic, pitch BMS/PVR/District for affiliate/partner API — this is the clean endgame and also a business moat (Skyscanner did exactly this).
