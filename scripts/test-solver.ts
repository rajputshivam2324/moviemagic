// Core semantics test — rewritten for solver v2 (per-transaction caps, MOV gates,
// payment-instrument exclusivity, GC card limits). Run: npm run test:engine
import { solve, grossOf, type Offer, type GCDeal, type Profile, type ShowContext } from "../lib/engine/solver";

const ctx: ShowContext = {
  channel: "PVR_DIRECT",
  lines: [{ klass: "CLASSIC", qty: 2, base: 260, fee: 0 }],
  gstPct: 18,
};

const offers: Offer[] = [
  {
    id: "pvr-icici-25", name: "PVR × ICICI 25% instant", provider: "ICICI|*", kind: "PERCENT", value: 25,
    cap: 100, capUnit: "TXN", mov: 250, maxDiscountedTickets: null, minTickets: 2, maxUsesPerMonth: 1,
    spendGate: null, daysOfWeek: null, channelScope: ["PVR_DIRECT"], code: null, stackGroup: "BANK",
    excludes: null, notes: null, tncUrl: null, sourceUrl: null, confidence: 80, validTill: null, status: "ACTIVE",
  },
  {
    id: "pvr-app100", name: "PVR APP100 first booking", provider: "PVR|APP100", kind: "FLAT", value: 100,
    cap: 100, capUnit: "TXN", mov: 250, maxDiscountedTickets: null, minTickets: 1, maxUsesPerMonth: 1,
    spendGate: null, daysOfWeek: null, channelScope: ["PVR_DIRECT"], code: "APP100", stackGroup: "PROMO",
    excludes: ["GC"], notes: null, tncUrl: null, sourceUrl: null, confidence: 95, validTill: null, status: "ACTIVE",
  },
  {
    id: "times-prime-pvr-bogo", name: "Times Prime PVR BOGO", provider: "TIMES_PRIME", kind: "BOGO", value: 200,
    cap: 200, capUnit: "TXN", mov: 500, maxDiscountedTickets: null, minTickets: 2, maxUsesPerMonth: 1,
    spendGate: null, daysOfWeek: null, channelScope: ["PVR_DIRECT"], code: null, stackGroup: "MEMBERSHIP",
    excludes: ["BANK", "WALLET", "PROMO", "GC"], notes: null, tncUrl: null, sourceUrl: null, confidence: 92,
    validTill: null, status: "ACTIVE",
  },
];

const gcDeals: GCDeal[] = [
  {
    id: "WOOHOO|PVR", vendor: "WOOHOO", brand: "PVR", discountPct: 21, denominations: [], customAmount: true,
    usageType: "MULTI", maxPerTxn: null, paymentModes: ["UPI", "CARD"], redeemOn: "PVR_DIRECT", stackingNote: null, deepLink: null, confidence: 85,
  },
  {
    id: "GYFTR|PVR", vendor: "GYFTR", brand: "PVR", discountPct: 17, denominations: [100, 250, 500, 1000, 2000, 5000],
    customAmount: false, usageType: "ONE_TIME", maxPerTxn: null, paymentModes: ["CARD"], redeemOn: "PVR_DIRECT",
    stackingNote: "one-time use — leftover forfeited", deepLink: null, confidence: 88,
  },
];

const profile: Profile = { cards: ["ICICI|Rubyx"], memberships: ["TIMES_PRIME"], spendGateMet: true };

const gross = grossOf(ctx);
console.log(`\nScenario: 2 × ₹260 on PVR_DIRECT, ICICI Rubyx + Times Prime`);
console.log(`Gross: ₹${gross}\n`);

const stacks = solve(ctx, offers, gcDeals, profile);
for (const s of stacks.slice(0, 6)) {
  console.log(`# ${s.title}  [${s.id}]`);
  console.log(`  checkout ₹${s.payAtCheckout} · GC purchase ₹${s.gcPurchase} · cashback later ₹${s.cashbackLater} · effective ₹${s.effectiveLater} · saves ${s.savingsPct}%`);
  for (const st of s.steps) console.log(`  → ${st}`);
  for (const w of s.warnings) console.log(`  ! ${w}`);
  console.log("");
}

// ---- assertions ----
let fail = 0;
const expect = (cond: boolean, msg: string) => { if (!cond) { console.error(`FAIL: ${msg}`); fail++; } };

// ICICI 25% is capped at ₹100 PER TRANSACTION (not ₹130 for two tickets),
// APP100 stacks with the card offer, so best legal no-GC stack = 520 − 200 = 320.
// Times Prime BOGO alone also lands at 320 (₹200 off) — a tie.
expect(gross === 520, `gross should be 520, got ${gross}`);
expect(stacks[0].effectiveLater === 320, `best legal stack = ₹320, got ₹${stacks[0].effectiveLater}`);
expect(
  stacks.some((s) => s.offerIds.includes("pvr-icici-25") && s.offerIds.includes("pvr-app100") && s.effectiveLater === 320),
  "ICICI 25% + APP100 stack should exist at ₹320",
);
expect(
  stacks.some((s) => s.offerIds.includes("times-prime-pvr-bogo") && s.effectiveLater === 320),
  "Times Prime BOGO stack should exist at ₹320",
);
// instant card discount CANNOT ride on a 100%-voucher payment (no card transaction at checkout)
expect(
  !stacks.some((s) => s.offerIds.includes("pvr-icici-25") && s.gcDealId === "WOOHOO|PVR"),
  "ICICI instant discount must not combine with a full-coverage GC",
);
// neither seller says its voucher works with card offers, so none ride on one
expect(!stacks.some((s) => s.gcDealId && s.offerIds.length), "no offer may combine with a GC whose terms do not allow it");
// all-voucher route (no offers at all): 520 → ×0.79 = ₹411
const gcOnly = stacks.find((s) => s.offerIds.length === 0 && s.gcDealId === "WOOHOO|PVR");
expect(Boolean(gcOnly && gcOnly.effectiveLater === 411), `all-voucher route should be ₹411, got ₹${gcOnly?.effectiveLater}`);
// exclusivity rules
expect(!stacks.some((s) => s.offerIds.includes("pvr-app100") && s.gcDealId), "APP100 must never combine with a GC");
expect(!stacks.some((s) => s.offerIds.includes("times-prime-pvr-bogo") && s.offerIds.length > 1), "Times Prime must never combine with anything");
expect(!stacks.some((s) => s.offerIds.includes("times-prime-pvr-bogo") && s.gcDealId), "Times Prime T&C: no vouchers");
// every stack's money adds up: outNow = payAtCheckout + gcPurchase, effective = outNow − cashback
expect(
  stacks.every((s) => s.payAtCheckout >= 0 && s.gcPurchase >= 0 && s.outNow === s.payAtCheckout + s.gcPurchase && s.effectiveLater === Math.max(0, s.outNow - s.cashbackLater)),
  "stack money invariant broken",
);

if (fail === 0) console.log("✅ all core solver assertions passed");
else { console.error(`❌ ${fail} assertion(s) failed`); process.exit(1); }
