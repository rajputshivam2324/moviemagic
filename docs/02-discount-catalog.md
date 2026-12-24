# 02 — Discount Catalog (the mechanisms)

There are exactly **11 classes of discount** in the Indian movie-ticket market. Every concrete offer
we catalogued (`data/offers.yaml`) is an instance of one of these. The engine only needs to implement
these 11 classes to cover ~everything.

For each: **mechanism → math → real instances found (2026-11-12) → engine rule → watch-outs.**

---

## 1. Card instant discount (% off, capped)

**Math:** `discount = min(pct × subtotal, cap_inr)` applied at checkout.
**Instances:** ICICI 25% (BMS), HDFC Times 25% (50% tier on some), IDBI 25% up to ₹250, YES First 25%,
Axis Neo 10%, Federal 10% up to ₹200, Kotak Cashback+ 20% up to ₹150, Indian Bank Youth 50% up to ₹300.
**Engine rule:** stacks with fees paid normally; **BMS adds a processing fee to redeem** — include it.
**Watch-outs:** often excluded on GC payment; monthly/quarterly frequency caps; some are debit vs credit-specific.

## 2. BOGO (buy 1 get 1 free, capped)

**Math (2 tickets):** `discount = min(price_of_cheaper_ticket, cap_inr)`; you pay ticket 1 + fees on both.
**Instances (from BMS offers page, 50+ found):** AU Zenith+ (₹500), Axis Olympus / Reserve / Burgundy,
CUB SalarySe LevelUP (₹500), Canara (₹100), DBS Vantage (₹500, 2×/month), DBS Spark (₹200), DCB/IOB/SBM/YES
novio, **HSBC Saturdays-only, BMS-app-only** (Premier, Privé, Taj), ICICI Emeralde Private & Diamant,
IndusInd family (Legend, Nexxt, Duo, Signature, Iconia, Intermiles, eLITE + super-premium Indulge/Crest/
Celesta), Indian Bank, J&K Mastercard, PNB Luxura, RuPay EKAA, SC Beyond (₹1,000!), TVS Credit RBL,
YES Marquee, Yes Private (+50% non-movies), Zagg RuPay, City Union (₹250). On PVR direct: Axis Business
Supreme/Prestige debit BOGO. On District: "pass"-based 1+1 (1 free ticket per txn, 3 txns).
**Engine rule:** requires qty ≥ 2 (usually exactly 2); free ticket = cheaper of the two; caps everything.
**The key insight:** BOGO usually **beats** a 25% discount for pairs, and **loses** for singles —
this comparison IS the product. Example on ₹260×2: BOGO → ₹260 + fees ≈ ₹340 (₹170/ticket)
vs ICICI 25% → ₹390 + fees ≈ ₹470 (₹235/ticket).
**Watch-outs:** max 1–2×/month; day/app restrictions; excluded from group bookings; processing fee applies.

## 3. Flat ₹ off (per txn / per quarter)

**Math:** `discount = min(flat_inr, subtotal)`.
**Instances:** BoB RuPay Tiara ₹250, Bank of India RuPay Select ₹250, PNB ₹250/quarter,
Union Diva & Unicorn ₹250, ZET ₹100.
**Engine rule:** trivial; watch frequency windows (quarterly resets get botched constantly).

## 4. Monthly free-ticket entitlements (use-it-or-lose-it credits)

**Math:** marginal cost of the movie ≈ **₹0** if the entitlement is unused and about to lapse.
**Instances:** SBI Elite 2 free/mo (or ₹500), Reliance SBI Prime 1/mo (₹250), AURUM 4 tickets or ₹1,000/mo,
RBL PLAY ₹500/mo + ₹100 F&B, Bandhan up to ₹1,000/mo.
**Engine rule:** entitlements are **user-declared counters** ("SBI Elite free tickets left this month: 1").
When an entitlement is available, it's usually the winning path — **and the engine should nudge before expiry**
("your 2 SBI Elite free tickets lapse in 3 days").
**Watch-outs:** entitlement ≠ zero fees; booking fee still applies.

## 5. Wallet / UPI deferred cashback

**Math:** `discount` arrives *later* to a wallet — show as effective price with a `deferred` bucket.
**Instances:** Paytm UPI+RuPay up to ₹300 (BMS-listed), Paytm 5% up to ₹100 codes, Paytm fee-offer
50% up to ₹150 on 2+ tickets, PVR UPI ₹75/₹50, PayZapp HDFC 25% cashback, Mobikwik/Freecharge/Amazon Pay deals.
**Engine rule:** two scores per path — **cash out-of-pocket now** vs **effective after cashback**; rank by
default on effective, but display both ("₹208 now, ₹158 after Paytm cashback, credited in 3 days").
**Watch-outs:** minimum ticket counts, first-N-transactions limits, voucher (not cash) payouts.

## 6. Discounted gift cards (arbitrage on the payment itself)

**Math:** `gc_savings = gc_discount_rate × amount_paid_via_gc`.
**Instances:** CRED Cinépolis 28%, CRED PVR 19–25%, Woohoo PVR 10% / District 4% / BMS 4%,
VoucherMart PVR 16%, Zingoy/Telegram resale ~face value or less.
**Engine rule:** GC is a payment route with a discount rate, bought *before* checkout. Handle:
- **split payment** (GC covers part, card covers rest),
- **residual balance** (₹500 GC on a ₹310 booking → ₹190 remains; engine tracks it as an asset,
  values the residual at the *next* planned movie, never forces it),
- **double dip**: pay for the GC with a rewards card (GC discount + card reward points).
**Watch-outs:** GC stock is flash (CRED sellouts); some platforms exclude GC payment from offer codes
(must verify per platform × offer); expiry dates; resale fraud risk.

## 7. Platform first-user promos (one-shot)

**Math:** `flat/pct off`, one time per phone/account.
**Instances:** District first-booking up to ₹200 (seen as FILM200), District BOGO for first-time users,
ZET ₹100, BMS new-user coupons.
**Engine rule:** `one_shot: true` — eligibility is **user-declared** ("I haven't booked on District yet").
When eligible, first-user promos are usually the global optimum for that booking. After use, the engine
silently drops them from that user's graph.
**Guardrail:** we never create accounts or engineer eligibility. Pure Skyscanner behavior.

## 8. Affiliate / cashback-portal cashback

**Math:** `% of booking value` paid by the affiliate network, delayed 30–90 days.
**Instances:** CashKaro BMS (up to 25% seen historically), EarnKaro, PaisaWapas.
**Engine rule:** a **route modifier**: same listing, different entry link. Stacks with in-app offers
because the money comes from affiliate commission on a different rail. Bucket: `deferred`.

## 9. Loyalty points & subscriptions (amortization)

**Math:** convert membership to per-ticket amortized cost; only wins when usage pattern fits.
**Instances:** PVR Passport ₹349/mo → 4 Mon–Thu movies = ₹87/movie; PVR Priv points; INOX club;
birthday free tickets (multiple chains); Kotak PVR-INX card: ongoing 5% tickets + 20% F&B.
**Engine rule:** model as an instrument with a `per_use_cost` and constraints (day/time windows).
**Watch-outs:** subscription break-even is user-specific; show the math, not just the price.

## 10. Platform fee differentials & chain-direct pricing

**Math:** same show, different fee: BMS ₹40–90 vs District/PVR-direct often ₹0–30. On a ₹260 ticket
that's **15–30% of the final price, before any offer**.
**Instances:** District fee promos; PVR app often fee-free; chain-direct booking windows (some chains
release seats on their own app earlier/cheaper); Tue/wkday chain discounts (Blockbuster Tuesdays,
Senior Mondays, Fun Fridays); Google/metro city differentials.
**Engine rule:** fee structure is a first-class listing attribute; never assume parity.

## 11. Card reward points as movie money (indirect)

**Math:** `reward_value = points_earned × redemption_value` on the booking *and* on the GC purchase.
**Instances:** Amex SmartEarn 5× on BMS/PVR; HDFC SmartBuy 5×/10×; Kotak League Platinum → 4 PVR tickets
per ₹1.25L/6mo; SBI/standard 1–5% returns.
**Engine rule:** secondary bucket `rewards_earned` — displayed, never double-counted into "price".

---

## Stacking model (how the engine combines these)

Offers declare a **stack group**; the engine composes at most one per group:

| Group | Members | Rule |
|---|---|---|
| `SITE_PROMO` | coupon codes, first-user promos | 1 per txn |
| `CARD_OFFER` | BOGO, % discount, flat ₹ off | 1 per txn; BOGO usually excludes % offers |
| `GIFT_PAY` | discounted gift card payment | often excludes SITE_PROMO; verify per platform |
| `DEFERRED_CASHBACK` | wallet/UPI cashback, affiliate cashback | usually stacks with everything |
| `MEMBERSHIP` | entitlements, points, Passport | stacks unless the txn itself is free |
| `FEE_LEVEL` | fee-free promos | independent |

**Combinations that we've seen empirically work** (to verify per platform):
BOGO card + wallet cashback; 25% card + affiliate cashback; GC purchase (with rewards card) + GC redemption;
Passport + member F&B discounts. **Never assume** — each platform × offer gets a `stack_policy` field.

## What we deliberately do NOT build

- Coupon *code* lists of unknown provenance (junk, breaks trust) — only catalogued offers with sources.
- Automated multi-accounting for first-user promos (fraud).
- Reselling tickets (legal gray zone, platform ToS breach).
