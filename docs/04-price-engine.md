# 04 — Price Engine (effective-price math)

This is the heart. One function, fully specified:

```
effective_price(Path) = cash_now − deferred_cashback − giftcard_savings
```

And cash_now decomposes fully:

```
cash_now = Σ base_price(ticket × qty)            # seat-class specific
         + fees(platform, qty)                   # convenience fee + GST
         + offer_processing_fee(each redeemed offer)
         − instant_discount(offers)              # capped, frequency-checked
         − fee_waiver(offers)
         − bogo_discount(offer, ticket_prices)   # min(cheaper_ticket, cap)
         + giftcard_topup                        # amount paid by card when GC is short
```

## Rules the engine enforces

| # | Rule | Source evidence |
|---|---|---|
| R1 | Convenience fee is per-ticket and format-dependent (recliners pay more) | The Hindu: 7–16% of ticket price |
| R2 | BMS charges a **processing fee to apply an offer** — add per redemption | BMS offers page, every card offer: "Processing fee applicable" |
| R3 | BOGO free ticket = **cheaper of the two**, capped at `cap_inr` | Standard BOGO T&C |
| R4 | BOGO typically requires exactly 2 tickets; >2 splits into pairs or ignores extras | T&C pages |
| R5 | Frequency counters live on the **instrument**, not the offer (per card per month/quarter) | e.g. DBS Vantage 2×/month; PNB ₹250/quarter |
| R6 | Gift-card payment often excluded from coupon redemption — check `excluded_payments` | Per-platform verification task |
| R7 | Deferred cashback never reduces cash_now; shown in a separate bucket | Wallet/UPI offers |
| R8 | First-user promos are `one_shot` — after use, removed from that user's graph | Eligibility self-declared |
| R9 | GC residual balance is an asset, valued at user's next planned purchase, never wasted silently | Product decision |
| R10 | Entitlements (free tickets/mo) are consumed before money, only when the user wants that show | Product decision |

## Ranking output (per show)

```
1. PVR direct + Axis BOGO debit ......... ₹390/two-tickets   (₹195/ticket)   [confidence 0.9]
   "Uses this month's BOGO. 0 fee on PVR app."
2. District first-user + rewards 10% .... ₹468 → ₹320 after ₹200 off          [confidence 0.7]
   "One-shot. Only if you haven't booked on District."
3. BMS + AU Zenith+ BOGO ................ ₹400                (₹200/ticket)   [confidence 0.9]
   "₹500 cap fine at ₹260/ticket. Processing fee ₹20 included."
4. Naive BMS ............................ ₹640                (₹320/ticket)   [baseline]
   "What most people pay."
```

## Edge cases (each one is a UI feature, not a footnote)

1. **Odd quantities** (3 tickets): BOGO covers 2; engine shows "pair + single" split across two paths,
   or compares BOGO-pair + 25%-on-single vs 25%-on-all.
2. **Price-class mixing**: couple wants 1 Recliner (₹490) + 1 Classic (₹260) — BOGO free = ₹260 (cheaper),
   so BOGO total = 490; if instead free = "same class" per T&C, math changes → `free_class_policy` field.
3. **GC short by ₹10**: engine prefers topping up with card (₹10) over buying a second GC.
4. **Two people, two cards**: engine can compose per-ticket paths (split booking) — show as advanced mode.
5. **Cashback vs instant**: ₹100 instant beats ₹150 cashback *for cash-flow-sensitive users*;
   toggle in settings, default "effective price".
6. **Expiring entitlements beat everything this week**: nudge system ("2 SBI Elite free tickets lapse Sunday").
7. **Dynamic pricing on re-releases**: PricePoint history detects abnormal bases; show "price 22% above
   this cinema's 90-day median for this slot".

## What the engine must NEVER do

- Never claim a discount without a source URL + verification date in the catalog.
- Never rank an unverified offer above verified ones.
- Never hide a fee (processing fee, GST on fees) from the breakdown — trust is the product.
- Never fabricate first-user eligibility.
