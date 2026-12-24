# 03 — Data Model

The unit of output is not a price. It is a **Path** — a fully-specified, executable route to a ticket
at an effective price. This doc defines the entities and the solver contract.

```
User ──instruments──► InstrumentGraph
City  ──crawl──► ListingGraph
Offers ──catalog──► OfferGraph
                              └──► PATH SOLVER ──► Path[] (ranked, executable)
```

---

## Entities

### Catalog domain (our crawl output)

```yaml
Movie:
  id, title, languages[], formats[]        # 2D/3D/IMAX/4DX
Cinema:
  id, name, chain_id, city_id, geo, screens[]
Show:                                       # a specific screening
  id, cinema_id, movie_id, starts_at, screen_id, format
Listing:                                    # platform view of a show — THE compare unit
  id, show_id, platform_id
  seat_classes[]: {name, base_price_inr}    # Classic/Recliner/Recliner-Luxe...
  fee_structure:                            # per platform, per booking
    per_ticket_inr | pct, gst_note, zero_fee_promo?
  seat_availability_snapshot
  deep_link_template                        # we never sell; we route
PricePoint:                                 # our unique dataset (history)
  listing_id, observed_at, price, fee, availability
```

### Offer domain

```yaml
Offer:
  id
  mechanism        # one of the 11 classes from docs/02
  scope:
    platforms[]    # bms, district, paytm, pvr, inox, cinepolis...
    cinemas[]?     # optional chain/cinema restriction
    cities[]?      # optional
    seat_classes?  # e.g. excl. recliners
    formats?
  value:
    type           # pct | flat | bogo | free_ticket | cashback | fee_waiver
    pct?, flat_inr?, cap_inr?, applies_to        # tickets | subtotal | fees
  constraints:
    min_tickets, max_tickets
    frequency      # once | daily | weekly | monthly | quarterly + n
    days[]?        # e.g. HSBC BOGO = Saturdays only
    app_only?      # e.g. HSBC = BMS mobile app only
    new_user_only? # one_shot per account
    min_spend?
    excluded_payments[]   # e.g. cannot pay via gift card
  cost_to_redeem:
    processing_fee_inr?    # BMS charges one — a first-class field, not a footnote
  stack_policy:
    stack_group    # SITE_PROMO | CARD_OFFER | GIFT_PAY | DEFERRED_CASHBACK | MEMBERSHIP | FEE_LEVEL
    excludes[]     # explicit offer ids / mechanism classes
  provenance:
    source_url, source_tier, tnc_text, verified_at, confidence   # source_page | unverified | receipt_confirmed
```

### User domain

```yaml
User:
  city_id
  InstrumentGraph:
    cards[]:              # PRODUCT NAMES ONLY, never numbers
      {product: "AU Zenith+", network, issuer, monthly_bogo_used?: counter,
       monthly_entitlement?: {n_free_tickets_left, cap_inr}}
    wallets[]: {paytm, amazon_pay, payzapp, ...}
    upi_apps[]: {paytm, gpay, phonepe}
    giftcards[]: {brand, balance_inr, expiry, acquired_at, discount_rate_paid}
    memberships[]: {pvr_priv, passport: {movies_left, valid_till}, inox_club}
    one_shot_avail[]:     # which first-user promos user still qualifies for (self-declared)
    reward_cards_meta[]:  # points rates for the rewards_earned bucket
```

### Output domain

```yaml
Path:
  listing_id, seat_class, qty
  applied_offers[]:       # with role per offer
  pay_route:
    parts[]: {instrument: card|wallet|upi|giftcard, amount, gc_discount_rate?}
  economics:
    subtotal_inr          # base tickets
    fees_inr              # platform fee + GST + offer processing fee
    instant_discount_inr
    giftcard_savings_inr  # from buying the GC at discount
    deferred_cashback_inr
    rewards_earned_value_inr    # informational
    cash_now_inr          # what leaves the bank account at checkout
    effective_price_inr   # cash_now − deferred − giftcard_savings  ← THE NUMBER
    per_ticket_effective_inr
  confidence: 0..1        # f(offer confidence, price freshness, receipt history)
  steps[]:                # executable recipe
    - {n: 1, text: "Buy ₹500 PVR GC on CRED at 20% off (₹400) with your Amex", link}
    - {n: 2, text: "Open PVR app, select these 2 seats", link}
    - {n: 3, text: "Pay ₹208: ₹500 GC + ₹0 card", link}
  tradeoff_notes[]        # "uses this month's only BOGO", "₹190 GC balance left", "cashback in 3 days"
```

---

## The solver contract

Input: `(city, movie, date, seat_class?, qty, InstrumentGraph)` → Output: ranked `Path[]`.

Algorithm (small enough for brute-force + pruning — no clever CSP needed at MVP):

1. **Normalize listings**: join by (cinema, show starts_at, screen, format) across platforms.
   Fuzzy-match cinema names (chain + mall + city keys), movie titles (title + language + format).
2. **Candidate offers**: `Offer.scope ∩ (listing, qty, seats, day) ∩ InstrumentGraph`.
3. **Enumerate stacks**: at most 1 offer per stack-group → usually ≤ 8 valid combos per listing.
4. **Price each stack**: apply in order — fee_waiver → SITE_PROMO → CARD_OFFER → GIFT_PAY split →
   DEFERRED_CASHBACK. BOGO math: `free = min(cheaper_ticket, cap)`.
5. **Score**: sort by `effective_price_inr`; tiebreak by `cash_now_inr` (cash-flow preference),
   then `confidence`.
6. **Render**: top 3–5 paths + always show the naive path (what a normal user pays) as the baseline
   — **"You save ₹X"** is the entire pitch.
7. **Explain**: every path carries steps + tradeoffs. No black-box numbers.

### Worked example — the user's ₹260 show, 2 tickets

| Path | Math | Cash now | Effective |
|---|---|---|---|
| Naive BMS | 2×260 + 2×60 fee | ₹640 | ₹640 |
| District (fee-free) | 2×260 | ₹520 | ₹520 |
| BMS + ICICI 25% | 520−130 + fees 120 + proc ₹20 | ₹530 | ₹530 |
| BMS + AU Zenith+ BOGO (cap 500) | 260 + 0 + fees 120 + proc ₹20 | ₹400 | ₹400 (₹200/ticket) |
| PVR direct + CRED GC (20% off) | 520×0.8 + ₹0 fee | ₹416 | ₹416 |
| **PVR direct + Axis BOGO debit (50% up to 250)** | 260+130 + ₹0 fee | **₹390** | ₹390 |
| District first-user ₹200 off (if eligible) | 520−200 | **₹320** | ₹320 |

Winner depends on **instruments** — exactly the point. Same show, spread ₹320–₹640.

---

## Storage (MVP → scale)

- **MVP:** SQLite/Postgres. `listings`, `shows`, `offers`, `price_points`, `users`, `instruments`.
  Offer catalog in YAML (git-versioned, reviewable) → compiled into DB.
- **Scale:** Postgres + Redis cache for city/movie/show lookups; crawler workers per platform;
  offer pages cron daily; receipt-verification pipeline as user reports arrive.

## Confidence scoring

```
confidence(offer) = base(source tier: 0.9 first-party page / 0.5 community)
                  × decay(days since verified, half-life ~30d)
                  × receipt_history_factor(plataform×city)
confidence(path) = min(confidences of applied offers) × price_freshness
```

Any path ranked #1 with confidence < 0.7 gets a visible "reported price may have changed" chip.
