// STRESS SUITE — every scenario is a real booking a real user makes.
// If any of these lie, a human pays more than the app promised. Run: npx tsx scripts/stress-solver.ts
import {
  solve, grossOf, subtotalBase, planGc,
  type Offer, type GCDeal, type Profile, type ShowContext, type SeatLine,
} from "../lib/engine/solver";
import { gcIsFresh, GC_MAX_AGE_MS } from "../lib/engine/fresh";
import { providerMatches, providerKey } from "../lib/engine/provider";

let pass = 0, fail = 0;
const ok = (cond: boolean, name: string, detail = "") => {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.error(`  FAIL ${name} ${detail}`); }
};

const line = (qty: number, base: number, klass = "CLASSIC", fee = 0): SeatLine => ({ klass, qty, base, fee });
const mkCtx = (channel: string, lines: SeatLine[], opts: Partial<ShowContext> = {}): ShowContext => ({
  channel, lines, gstPct: 18, ...opts,
});
const mkOffer = (o: Partial<Offer> & Pick<Offer, "id" | "kind">): Offer => ({
  name: o.id, provider: "X|*", value: 0, cap: null, capUnit: "TXN", mov: null, maxDiscountedTickets: null,
  minTickets: null, maxUsesPerMonth: 1, spendGate: null, daysOfWeek: null, channelScope: ["PVR_DIRECT", "BMS", "DISTRICT"],
  code: null, stackGroup: "PROMO", excludes: null, notes: null, tncUrl: null, sourceUrl: null,
  confidence: 90, validTill: null, status: "ACTIVE", ...o,
} as Offer);
const mkGc = (o: Partial<GCDeal> & Pick<GCDeal, "id" | "redeemOn">): GCDeal => ({
  vendor: "V", brand: "PVR", discountPct: 10, denominations: [], customAmount: false, usageType: "MULTI", maxPerTxn: null,
  paymentModes: ["UPI"], stackingNote: null, deepLink: null, confidence: 90, ...o,
} as GCDeal);
const profile = (over: Partial<Profile> = {}): Profile => ({
  cards: ["ICICI|Rubyx"], memberships: [], spendGateMet: true, ...over,
});
const best = (stacks: ReturnType<typeof solve>) => stacks[0];

console.log("\n=== STRESS: booking like a real user ===\n");

// ─── S1 · family of 4, PVR app, ICICI card ────────────────────────────────
{
  const ctx = mkCtx("PVR_DIRECT", [line(4, 260)]);
  const icici = mkOffer({ id: "icici", kind: "PERCENT", value: 25, cap: 100, stackGroup: "BANK", minTickets: 2, provider: "ICICI|*" });
  const app100 = mkOffer({ id: "app100", kind: "FLAT", value: 100, mov: 250, code: "APP100", excludes: ["GC"] });
  const gc = mkGc({ id: "WO|PVR", redeemOn: "PVR_DIRECT", discountPct: 21, customAmount: true });
  const s = solve(ctx, [icici, app100], [gc], profile());
  // 25% of ₹1040 = ₹260 → capped at ₹100 (per-TXN cap, NOT ₹100×4 tickets)
  ok(s.some((x) => x.offerIds.includes("icici") && x.discountNow === 100), "S1 ICICI txn-cap = ₹100 (not ₹400)", `got ${s.find((x) => x.offerIds.includes("icici"))?.discountNow}`);
  // family: coupon stack 840; the GC route must beat it and must never carry the coupon
  const couponStack = s.find((x) => x.offerIds.includes("app100") && !x.gcDealId);
  ok(couponStack?.effectiveLater === 840, "S1 ICICI+APP100 = ₹840, no GC", `got ${couponStack?.effectiveLater}`);
  ok(!s.some((x) => x.offerIds.includes("app100") && x.gcDealId), "S1 APP100 never with GC");
  ok(best(s).effectiveLater < 840 && best(s).gcDealId != null, "S1 GC route beats the coupon for a family", `got ₹${best(s).effectiveLater}`);
}

// ─── S2 · date night, recliner ₹450×2 ────────────────────────────────────
{
  const ctx = mkCtx("PVR_DIRECT", [line(2, 450, "RECLINER")]);
  const icici = mkOffer({ id: "icici", kind: "PERCENT", value: 25, cap: 100, stackGroup: "BANK", minTickets: 2, provider: "ICICI|*" });
  const app100 = mkOffer({ id: "app100", kind: "FLAT", value: 100, mov: 250, excludes: ["GC"] });
  const tp = mkOffer({ id: "tp", kind: "BOGO", value: 200, cap: 200, stackGroup: "MEMBERSHIP", mov: 500, minTickets: 2, excludes: ["BANK", "WALLET", "PROMO", "GC"], provider: "TIMES_PRIME" });
  const gc = mkGc({ id: "WO|PVR", redeemOn: "PVR_DIRECT", discountPct: 21, customAmount: true });
  const gyftr = mkGc({ id: "G|PVR", redeemOn: "PVR_DIRECT", discountPct: 17, denominations: [100, 250, 500, 1000], usageType: "ONE_TIME" });
  const s = solve(ctx, [icici, app100, tp], [gc, gyftr], profile({ memberships: ["TIMES_PRIME"] }));
  // no card offer on a voucher: Times Prime ₹700 beats Woohoo ₹711 and ICICI ₹800
  ok(!s.some((x) => x.offerIds.includes("icici") && x.gcDealId), "S2 ICICI never rides a gift card that does not allow it");
  ok(best(s).effectiveLater === 700, "S2 recliner best = Times Prime ₹700", `got ₹${best(s).effectiveLater}`);
  ok(s.some((x) => x.gcDealId === "WO|PVR" && x.effectiveLater === 711), "S2 Woohoo alone = ₹711");
  ok(s.some((x) => x.offerIds.includes("tp") && x.effectiveLater === 700), "S2 Times Prime solo = ₹700");
  ok(!s.some((x) => x.offerIds.includes("tp") && x.gcDealId), "S2 TP never rides with GC");
}

// ─── S3 · single ₹200 ticket — MOV gate must bite ────────────────────────
{
  const ctx = mkCtx("PVR_DIRECT", [line(1, 200)]);
  const app100 = mkOffer({ id: "app100", kind: "FLAT", value: 100, mov: 250 });
  const icici = mkOffer({ id: "icici", kind: "PERCENT", value: 25, cap: 100, stackGroup: "BANK", minTickets: 2, provider: "ICICI|*" });
  const gc = mkGc({ id: "WO|PVR", redeemOn: "PVR_DIRECT", discountPct: 21, customAmount: true });
  const s = solve(ctx, [app100, icici], [gc], profile());
  ok(!s.some((x) => x.offerIds.includes("app100")), "S3 APP100 illegal below MOV ₹250");
  ok(!s.some((x) => x.offerIds.includes("icici")), "S3 ICICI needs 2+ tickets");
  ok(best(s).effectiveLater === 158, "S3 best legal = GC only ₹158", `got ₹${best(s).effectiveLater}`);
}

// ─── S4 · BMS Saturday: card offer vs wallet cashback are the SAME rupee ──
{
  const ctx = mkCtx("BMS", [line(2, 300, "CLASSIC", 30)], { processingFee: 20 });
  const rubyx = mkOffer({ id: "rubyx", kind: "PERCENT", value: 25, cap: 150, stackGroup: "BANK", provider: "ICICI|Rubyx", channelScope: ["BMS"] });
  const paytm = mkOffer({ id: "paytm", kind: "CASHBACK", value: 100, stackGroup: "WALLET", provider: "PAYTM_UPI", channelScope: ["BMS"] });
  const payback = mkOffer({ id: "payback", kind: "CASHBACK", value: 250, stackGroup: "POINTS", provider: "PAYBACK" });
  const s = solve(ctx, [rubyx, paytm, payback], [], profile({ memberships: ["PAYBACK"] }));
  // gross 671; Rubyx 150 + processing 20 → 541; PAYBACK +250 later → ₹291 effective
  ok(!s.some((x) => x.offerIds.includes("rubyx") && x.offerIds.includes("paytm")), "S4 card + wallet cashback never co-exist");
  ok(best(s).effectiveLater === 291, "S4 best = Rubyx+PAYBACK ₹291", `got ₹${best(s).effectiveLater}`);
  const walletStack = s.find((x) => x.offerIds.includes("paytm"));
  ok(walletStack != null && !walletStack.offerIds.includes("rubyx"), "S4 wallet stack exists, card-free");
}

// ─── S5 · GyFTR one-time GC: no multi-card greed, remainder on card ──────
{
  const { partial } = planGc(530, [mkGc({ id: "G1", redeemOn: "PVR_DIRECT", discountPct: 17, denominations: [100, 250, 500, 1000, 2000, 5000], usageType: "ONE_TIME" })], "PVR_DIRECT");
  ok(partial != null && partial.face === 500, "S5 ONE_TIME buys ONE ₹500 card", `face=${partial?.face}`);
  ok(partial?.uncovered === 30 && partial.outNow === Math.ceil(500 * 0.83) + 30, "S5 ₹30 remainder stays on card", JSON.stringify(partial));
  // MULTI with same denoms must NOT stop at one card when a ₹100 card fits
  const p2 = planGc(1100, [mkGc({ id: "M1", redeemOn: "PVR_DIRECT", discountPct: 10, denominations: [100, 500, 1000], usageType: "MULTI" })], "PVR_DIRECT");
  ok(p2.full?.face === 1100 && p2.full.uncovered === 0, "S5 MULTI covers ₹1100 fully", JSON.stringify(p2.full));
  // Hubble-style 1-per-transaction cap can never cover ₹1100 with a ₹1000 max card
  const p3 = planGc(1100, [mkGc({ id: "O1", redeemOn: "PVR_DIRECT", discountPct: 10, denominations: [100, 500, 1000], usageType: "ONE_TIME", maxPerTxn: 1 })], "PVR_DIRECT");
  ok(p3.partial?.face === 1000 && p3.partial.uncovered === 100, "S5 maxPerTxn=1 caps at one card", JSON.stringify(p3.partial));
}

// ─── S6 · GC channel discipline ──────────────────────────────────────────
{
  const p = planGc(530, [mkGc({ id: "PVRONLY", redeemOn: "PVR_DIRECT", discountPct: 21 })], "BMS");
  ok(p.full == null && p.partial == null, "S6 PVR GC never offered on a BMS booking");
}

// ─── S7 · spend-gate honesty: fresh card = no BOGO ───────────────────────
{
  const ctx = mkCtx("PVR_DIRECT", [line(2, 260)]);
  const sapphiro = mkOffer({ id: "sapphiro", kind: "BOGO", value: 500, cap: 500, stackGroup: "BANK", minTickets: 2, spendGate: 25000, provider: "ICICI|Sapphiro" });
  const s = solve(ctx, [sapphiro], [], profile({ cards: ["ICICI|Sapphiro"], spendGateMet: false }));
  ok(s.every((x) => !x.offerIds.includes("sapphiro")), "S7 unverified spend-gate → offer excluded");
  const s2 = solve(ctx, [sapphiro], [], profile({ cards: ["ICICI|Sapphiro"], spendGateMet: true }));
  ok(s2.some((x) => x.offerIds.includes("sapphiro") && x.discountNow === 260), "S7 verified gate → BOGO ₹260 (cheapest seat)");
}

// ─── S8 · day gates: HSBC Fri/Sat only, booking Sunday ───────────────────
{
  const ctx = mkCtx("DISTRICT", [line(2, 300)], { dayOfWeek: 0 });
  const hsbc = mkOffer({ id: "hsbc", kind: "BOGO", value: 750, cap: 750, stackGroup: "BANK", minTickets: 2, daysOfWeek: [5, 6], provider: "HSBC|Premier", channelScope: ["DISTRICT"] });
  const s = solve(ctx, [hsbc], [], profile());
  ok(s.every((x) => !x.offerIds.includes("hsbc")), "S8 HSBC never fires on Sunday");
}

// ─── S9 · ₹750 flat on a ₹520 booking — clamps, no negative ──────────────
{
  const ctx = mkCtx("PVR_DIRECT", [line(2, 260)]);
  const idfc = mkOffer({ id: "idfc750", kind: "FLAT", value: 750, stackGroup: "BANK", provider: "IDFC FIRST|Private" });
  const s = solve(ctx, [idfc], [], profile({ cards: ["IDFC FIRST|Private"] }));
  ok(s.every((x) => x.effectiveLater >= 0 && x.payAtCheckout >= 0), "S9 no negative money");
  ok(best(s).effectiveLater === 0, "S9 ₹520 booking fully covered → ₹0", `got ₹${best(s).effectiveLater}`);
}

// ─── S10 · mixed seat classes: 1 recliner + 1 classic ────────────────────
{
  const ctx = mkCtx("PVR_DIRECT", [line(1, 450, "RECLINER"), line(1, 260, "CLASSIC")]);
  const sapphiro = mkOffer({ id: "sapphiro", kind: "BOGO", value: 500, cap: 500, stackGroup: "BANK", minTickets: 2, provider: "ICICI|Sapphiro" });
  const app100 = mkOffer({ id: "app100", kind: "FLAT", value: 100, mov: 250, excludes: ["GC"] });
  const gc = mkGc({ id: "WO|PVR", redeemOn: "PVR_DIRECT", discountPct: 21, customAmount: true });
  const s = solve(ctx, [sapphiro, app100], [gc], profile({ cards: ["ICICI|Sapphiro"] }));
  // BOGO frees the CHEAPER seat: ₹260; +APP100 ₹100 → 710−360 = ₹350 best no-GC
  const mix = s.find((x) => x.offerIds.includes("sapphiro") && x.offerIds.includes("app100"));
  ok(mix?.discountNow === 360 && mix.effectiveLater === 350, "S10 BOGO frees cheaper seat + coupon = ₹350", JSON.stringify(mix?.discountNow));
  // GC route: 710−260 = 450 → ×0.79 = ₹356 — coupon stack wins here
  ok(best(s).effectiveLater === 350, "S10 best = ₹350", `got ₹${best(s).effectiveLater}`);
}

// ─── S11 · per-ticket caps (SBI-style ₹250/ticket) vs per-txn ────────────
{
  const ctx = mkCtx("BMS", [line(4, 300, "CLASSIC", 30)], { processingFee: 20 });
  const ticketCap = mkOffer({ id: "perTicket", kind: "PERCENT", value: 25, cap: 250, capUnit: "TICKET", stackGroup: "BANK", provider: "ICICI|Rubyx", channelScope: ["BMS"] });
  const txnCap = mkOffer({ id: "perTxn", kind: "PERCENT", value: 25, cap: 250, capUnit: "TXN", stackGroup: "BANK", provider: "ICICI|Rubyx", channelScope: ["BMS"] });
  const s1 = solve(ctx, [ticketCap], [], profile());
  const s2 = solve(ctx, [txnCap], [], profile());
  ok(s1[0].discountNow === 300, "S11 TICKET cap: 4×₹75 = ₹300", `got ${s1[0].discountNow}`);
  ok(s2[0].discountNow === 250, "S11 TXN cap: min(₹300, ₹250) = ₹250", `got ${s2[0].discountNow}`);
}

// ─── S12 · fee waiver math (BMS fees + GST) ──────────────────────────────
{
  const ctx = mkCtx("BMS", [line(2, 300, "CLASSIC", 30)]);
  const waiver = mkOffer({ id: "waiver", kind: "FEE_WAIVER", value: 0, stackGroup: "PROMO" });
  const s = solve(ctx, [waiver], [], profile());
  // fees 60 + GST 11 = ₹71 waived
  ok(s[0].discountNow === 71, "S12 FEE_WAIVER = fees + fee-GST = ₹71", `got ${s[0].discountNow}`);
}

// ─── S13 · GC economics sanity: never recommend overbuying ───────────────
{
  // booking ₹95: below smallest ₹100 denom AND below the ₹100 floor → no GC advice
  const p = planGc(95, [mkGc({ id: "X", redeemOn: "PVR_DIRECT", discountPct: 21, denominations: [100] })], "PVR_DIRECT");
  ok(p.full == null && p.partial == null, "S13 no GC advice for ₹95 booking");
  // custom-amount GC fits exactly
  const p2 = planGc(95, [mkGc({ id: "Y", redeemOn: "PVR_DIRECT", discountPct: 21, customAmount: true })], "PVR_DIRECT");
  ok(p2.full == null && p2.partial == null, "S13 GC floor ₹100 respected even for custom amounts");
}

// ─── S14 · determinism + full ranking order ──────────────────────────────
{
  const ctx = mkCtx("PVR_DIRECT", [line(2, 260)]);
  const icici = mkOffer({ id: "icici", kind: "PERCENT", value: 25, cap: 100, stackGroup: "BANK", minTickets: 2, provider: "ICICI|*" });
  const gc = mkGc({ id: "WO|PVR", redeemOn: "PVR_DIRECT", discountPct: 21 });
  const a = solve(ctx, [icici], [gc], profile());
  const b = solve(ctx, [icici], [gc], profile());
  ok(a[0].id === b[0].id && a.map((x) => x.effectiveLater).join() === b.map((x) => x.effectiveLater).join(), "S14 solver deterministic");
  ok(a.every((x, i) => i === 0 || a[i - 1].effectiveLater <= x.effectiveLater), "S14 stacks sorted by effective price");
}

// ─── S15 · gross math with fees+GST, subtotal helpers ────────────────────
{
  const ctx = mkCtx("BMS", [line(2, 300, "CLASSIC", 30)]);
  ok(subtotalBase(ctx) === 600, "S15 subtotalBase 600");
  ok(grossOf(ctx) === 671, "S15 gross = 600+60+11 = 671", `got ${grossOf(ctx)}`);
}

// ─── S16 · instrument-bound offers die on 100%-voucher checkout ───────────
{
  const ctx = mkCtx("PVR_DIRECT", [line(2, 260)]);
  const paytm = mkOffer({ id: "paytm", kind: "CASHBACK", value: 100, stackGroup: "WALLET", provider: "PAYTM_UPI" });
  const icici = mkOffer({ id: "icici", kind: "PERCENT", value: 25, cap: 100, stackGroup: "BANK", minTickets: 2, provider: "ICICI|*" });
  const gc = mkGc({ id: "WO|PVR", redeemOn: "PVR_DIRECT", discountPct: 21, customAmount: true });
  const s = solve(ctx, [icici, paytm], [gc], profile());
  ok(!s.some((x) => x.offerIds.includes("paytm") && x.gcDealId), "S16 Paytm cashback never rides a full GC payment");
  ok(!s.some((x) => x.offerIds.includes("icici") && x.gcDealId), "S16 card instant-discount never rides a full GC payment");
  // all-voucher route: 520×0.79 = ₹411; wallet-only route: 520−100 = ₹420 → GC wins
  ok(best(s).effectiveLater === 411, "S16 best legal = all-voucher ₹411", `got ₹${best(s).effectiveLater}`);
  ok(s.some((x) => x.offerIds.includes("paytm") && !x.gcDealId && x.effectiveLater === 420), "S16 wallet-only stack exists at ₹420");
}


// ─── S17 · a gift card covers everything: card/app cashback is worth ₹0 ───
{
  const ctx = mkCtx("PVR_DIRECT", [line(2, 121)]); // ₹242
  const paytm = mkOffer({ id: "paytm", kind: "CASHBACK", value: 100, stackGroup: "WALLET", provider: "PAYTM_UPI" });
  const gc = mkGc({ id: "WO|PVR", redeemOn: "PVR_DIRECT", discountPct: 21, customAmount: true });
  const s = solve(ctx, [paytm], [gc], profile());
  const covered = s.filter((x) => x.gcDealId && x.payAtCheckout === 0);
  ok(covered.length > 0 && covered.every((x) => x.cashbackLater === 0 && !x.offerIds.includes("paytm")), "S17 no cashback on a ₹0 checkout");
  ok(s.every((x) => x.cashbackLater <= x.payAtCheckout), "S17 cashback never exceeds what that instrument pays");
  ok(s.every((x) => x.effectiveLater === x.outNow - x.cashbackLater && x.effectiveLater > 0), "S17 never '100% off'", `got ₹${best(s).effectiveLater}`);
}

// ─── S18 · cashback is capped by the money that went through the instrument ─
{
  const ctx = mkCtx("PVR_DIRECT", [line(1, 400)]);
  const cb = mkOffer({ id: "cb", kind: "CASHBACK", value: 300, stackGroup: "WALLET", provider: "PAYTM_UPI" });
  // a card whose seller says app offers work with it, so the two can meet
  const gc = mkGc({ id: "gc", redeemOn: "PVR_DIRECT", discountPct: 10, customAmount: false, denominations: [300], maxPerTxn: 1, stackingNote: "seller says: works on top of payment app offers" });
  const s = solve(ctx, [cb], [gc], profile());
  const part = s.find((x) => x.gcDealId && x.offerIds.includes("cb"));
  ok(!!part && part.payAtCheckout === 100 && part.cashbackLater === 100, "S18 ₹300 cashback on a ₹100 top-up pays ₹100", JSON.stringify(part && [part.payAtCheckout, part.cashbackLater]));
  ok(s.every((x) => x.effectiveLater >= x.outNow - x.cashbackLater && x.effectiveLater >= 0), "S18 effective = paid minus real cashback");
  const mov = mkOffer({ id: "mov", kind: "CASHBACK", value: 75, mov: 300, stackGroup: "WALLET", provider: "PAYTM_UPI" });
  ok(!solve(ctx, [mov], [gc], profile()).some((x) => x.gcDealId && x.offerIds.includes("mov")), "S18 ₹100 top-up does not meet a ₹300 minimum");
  const pctBack = mkOffer({ id: "fk", kind: "CASHBACK_PCT", value: 4, cap: 100, stackGroup: "BANK", provider: "AXIS|Flipkart" });
  const f = solve(ctx, [pctBack], [], profile({ cards: ["Axis|Flipkart"] })).find((x) => x.offerIds.includes("fk"));
  ok(!!f && f.payAtCheckout === 400 && f.cashbackLater === 16 && f.effectiveLater === 384, "S18 4% co-brand cashback = ₹16 later, not off the bill");
}

// ─── S19 · you must hold the app or card ──────────────────────────────────
{
  const ctx = mkCtx("PVR_DIRECT", [line(2, 260)]);
  const jupiter = mkOffer({ id: "j", kind: "CASHBACK", value: 100, stackGroup: "WALLET", provider: "JUPITER_UPI" });
  ok(!solve(ctx, [jupiter], [], profile()).some((x) => x.offerIds.includes("j")), "S19 app offer needs the app");
  ok(solve(ctx, [jupiter], [], profile({ wallets: ["JUPITER_UPI"] })).some((x) => x.offerIds.includes("j")), "S19 and applies once held");
  const smartbuy = mkGc({ id: "sb", vendor: "GYFTR-HDFCSMARTBUY", redeemOn: "PVR_DIRECT", discountPct: 17, customAmount: true });
  ok(solve(ctx, [], [smartbuy], profile()).every((x) => !x.gcDealId), "S19 HDFC SmartBuy gift card needs an HDFC card");
  ok(solve(ctx, [], [smartbuy], profile({ cards: ["HDFC|Regalia"] })).some((x) => x.gcDealId), "S19 and is used with one");
}

// ─── S20 · stale gift-card prices are not quoted ──────────────────────────
ok(gcIsFresh(Date.now() - GC_MAX_AGE_MS + 60_000) && !gcIsFresh(Date.now() - 39 * 86_400_000), "S20 14-day freshness limit");

// ─── S21 · one bank, many spellings ───────────────────────────────────────
{
  ok(providerMatches("AXIS|*", "Axis|MyZone"), "S21 Axis MyZone qualifies for AXIS|*");
  ok(providerMatches("KOTAK MAHINDRA BANK|*", "Kotak|Cashback+") && providerKey("YES_BANK|*") === providerKey("YES|*") && providerKey("AU|*") === providerKey("AU Bank|*"), "S21 Kotak / Yes / AU spellings");
  ok(!providerMatches("Axis|MyZone", "Axis|*") && !providerMatches("ICICI|Rubyx", "ICICI|Coral") && !providerMatches("HDFC|*", "ICICI|Coral"), "S21 no false matches");
  const ctx = mkCtx("PVR_DIRECT", [line(2, 260)]);
  const axis = mkOffer({ id: "axis", kind: "FLAT", value: 50, stackGroup: "BANK", provider: "AXIS|*" });
  ok(solve(ctx, [axis], [], profile({ cards: ["Axis|MyZone"] })).some((x) => x.offerIds.includes("axis")), "S21 solver uses the same rule");
}

// ─── S22 · monthly cap: a used offer is not offered again ─────────────────
{
  const ctx = mkCtx("PVR_DIRECT", [line(2, 260)]);
  const once = mkOffer({ id: "once", kind: "FLAT", value: 100, maxUsesPerMonth: 1 });
  const twice = mkOffer({ id: "twice", kind: "FLAT", value: 80, maxUsesPerMonth: 2 });
  const s = solve(ctx, [once, twice], [], profile({ usesThisMonth: { once: 1, twice: 1 } }));
  ok(!s.some((x) => x.offerIds.includes("once")) && s.some((x) => x.offerIds.includes("twice")), "S22 once-a-month used up, twice-a-month has one left");
}

// ─── S23 · nothing shown to people carries raw ids ────────────────────────
{
  const ctx = mkCtx("PVR_DIRECT", [line(2, 260)]);
  const o = mkOffer({ id: "x", name: "Rubyx offer", kind: "CASHBACK", value: 100, stackGroup: "BANK", provider: "ICICI|Rubyx", notes: "card: Credit Card · pvr vouId 13323" });
  const p = solve(ctx, [o], [], profile()).find((x) => x.offerIds.includes("x"))!;
  const text = [p.title, p.payWith, ...p.steps, ...p.warnings].join(" ");
  ok(p.payWith === "your ICICI Rubyx card" && !/\||_|vouId/.test(text), "S23 human wording", text);
}

// ─── S24 · a gift card pays for seats, never the fee or GST ───────────────
{
  const woohoo = (brand: string, pct: number) => mkGc({ id: `WO|${brand}`, brand, redeemOn: "PVR_DIRECT", discountPct: pct, customAmount: true });
  const pvr = best(solve(mkCtx("PVR_DIRECT", [line(2, 180, "CLASSIC", 23)]), [], [woohoo("PVR", 21)], profile()));
  ok(pvr.gcFace === 360 && pvr.gcPurchase === 285 && pvr.payAtCheckout === 54 && pvr.effectiveLater === 339, "S24 2×₹180: card 360 costs 285, plus fee and GST 54 = ₹339", JSON.stringify([pvr.gcFace, pvr.gcPurchase, pvr.payAtCheckout]));
  ok(pvr.steps.some((x) => x.includes("₹54 booking fee and GST, which gift cards do not cover")), "S24 and says the fee is paid separately", pvr.steps.join(" / "));
  const cine = best(solve(mkCtx("PVR_DIRECT", [line(2, 130, "NORMAL", 30)]), [], [woohoo("CINEPOLIS", 28)], profile()));
  ok(cine.gcFace === 260 && cine.gcPurchase === 188 && cine.effectiveLater === 259, "S24 2×₹130: card 260 costs 188, plus 71 = ₹259", JSON.stringify([cine.gcFace, cine.gcPurchase, cine.effectiveLater]));
  const fixed = best(solve(mkCtx("PVR_DIRECT", [line(2, 180, "CLASSIC", 23)]), [], [mkGc({ id: "d", redeemOn: "PVR_DIRECT", discountPct: 50, denominations: [100, 250, 500] })], profile()));
  ok(fixed.gcFace === 350 && fixed.payAtCheckout === 64, "S24 fixed cards stay within the seat price", JSON.stringify([fixed.gcFace, fixed.payAtCheckout]));
}

// ─── S25 · voucher + offer only when the seller's terms say so ────────────
{
  const ctx = mkCtx("PVR_DIRECT", [line(2, 400)]);
  const bank = mkOffer({ id: "bank", kind: "PERCENT", value: 25, cap: 100, stackGroup: "BANK", provider: "ICICI|*" });
  const code = mkOffer({ id: "code", kind: "FLAT", value: 100 });
  const nogc = mkOffer({ id: "nogc", kind: "FLAT", value: 100, excludes: ["GC"] });
  const combined = (note: string | null, o: Offer) =>
    solve(ctx, [o], [mkGc({ id: "g", redeemOn: "PVR_DIRECT", discountPct: 20, customAmount: true, stackingNote: note })], profile()).some((x) => x.gcDealId && x.offerIds.length);
  ok(!combined(null, bank) && !combined(null, code), "S25 silent terms: nothing is combined");
  ok(!combined("terms: not combinable with other promotions", code), "S25 nor when the seller says no");
  ok(combined("hubble: one card per transaction; stacks with brand offers", code), "S25 'works with brand offers' allows the seller's own code");
  ok(!combined("stacks with brand offers", bank), "S25 but that is not permission for a bank offer");
  ok(!combined("stacks with brand offers", nogc), "S25 and an offer that excludes vouchers always wins");
  const both = solve(ctx, [code], [mkGc({ id: "g", redeemOn: "PVR_DIRECT", discountPct: 20, customAmount: true, stackingNote: "stacks with brand offers" })], profile())[0];
  ok(both.gcFace === 700 && both.effectiveLater === 560, "S25 the card covers only the seats left after the code", JSON.stringify([both.gcFace, both.effectiveLater]));
}

// ─── S26 · cashback later is not a discount ───────────────────────────────
{
  const ctx = mkCtx("BMS", [line(2, 500)]);
  const zingoy = mkGc({ id: "ZINGOY|BMS", vendor: "ZINGOY", redeemOn: "BMS", discountPct: 10, customAmount: true });
  const coins = mkGc({ id: "C|BMS", redeemOn: "BMS", discountPct: 10, customAmount: true, stackingNote: "no instant discount, coins cashback later" });
  ok(solve(ctx, [], [zingoy, coins], profile()).every((x) => !x.gcDealId), "S26 Zingoy-style cashback is never priced as instant");
}

// ─── S27 · half off the second ticket ─────────────────────────────────────
{
  const ctx = mkCtx("DISTRICT", [line(2, 300)], { dayOfWeek: 5 });
  const visa = mkOffer({ id: "visa", kind: "BOGO_PERCENT", value: 50, stackGroup: "BANK", minTickets: 2, daysOfWeek: [0, 5, 6], provider: "Visa|Signature" });
  const s = solve(ctx, [visa], [], profile({ cards: ["Visa|Signature"] }));
  ok(best(s).effectiveLater === 450, "S27 2×₹300 = ₹450", `got ₹${best(s).effectiveLater}`);
  ok(solve(ctx, [visa], [], profile({ cards: ["Visa|Infinite"] }))[0].effectiveLater === 600, "S27 only for that card");
}

console.log(`\n${fail === 0 ? "✅" : "❌"} stress suite: ${pass} passed, ${fail} failed\n`);
if (fail > 0) process.exit(1);
