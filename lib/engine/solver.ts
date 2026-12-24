import { providerMatches } from "./provider";
import { payLabel, providerLabel, humanNote, gcCaveats, vendorName, brandName, CHANNEL_NAME } from "../labels";

// MovieMagic deal solver v2 — stress-hardened after walking the real booking funnel.
// Semantics are locked by scripts/stress-solver.ts (real booking scenarios).
//
// gross    = Σ seats×(base+fee) + GST on fees
// stack    = ≤1 payment-BOUND offer (card/wallet — you pay with ONE instrument)
//            + ≤1 per unbound group (PROMO / MEMBERSHIP / POINTS)
// outNow   = cash at checkout + cash spent buying discounted GCs today
// effectiveLater = outNow − cashback that arrives later (real money, later)

// CASHBACK_PCT: a percentage that comes back later (co-branded cards), not off the bill.
// BOGO_PERCENT: `value` % off the second ticket.
export type OfferKind = "BOGO" | "BOGO_PERCENT" | "FLAT" | "PERCENT" | "CASHBACK" | "CASHBACK_PCT" | "FEE_WAIVER";
export type StackGroup = "BANK" | "WALLET" | "PROMO" | "POINTS" | "MEMBERSHIP";
export type CapUnit = "TXN" | "TICKET";

export interface Offer {
  id: string;
  name: string;
  provider: string; // "ICICI|Rubyx" or wildcard "ICICI|*"
  kind: OfferKind;
  value: number; // ₹ (BOGO/FLAT/CASHBACK) or % (PERCENT)
  cap: number | null;
  capUnit: CapUnit; // TXN (default) = cap per booking; TICKET = cap per seat
  mov: number | null; // minimum ticket subtotal (pre-fee) for the offer to fire
  maxDiscountedTickets: number | null; // BOGO: how many seats can be discounted (pairs = floor(min(qty,mdt)/2)); default 2
  minTickets: number | null;
  maxUsesPerMonth: number | null;
  spendGate: number | null; // ₹ spend required in the qualifying window
  daysOfWeek: number[] | null; // 0=Sun..6=Sat
  channelScope: string[];
  code: string | null;
  stackGroup: StackGroup;
  excludes: string[] | null; // stack groups (or "GC") this cannot combine with
  notes: string | null;
  tncUrl: string | null;
  sourceUrl: string | null;
  confidence: number;
  validTill: number | null;
  status: string;
}

export interface GCDeal {
  id: string;
  vendor: string;
  brand: string;
  discountPct: number;
  denominations: number[] | null; // fixed denoms; ignored when customAmount
  customAmount: boolean; // arbitrary value allowed
  usageType: "ONE_TIME" | "MULTI" | "UNCLEAR"; // leftover balance: lost, kept, or not settled by the terms
  tiers?: { method: string; pct: number; code: string }[] | null; // first = the one discountPct is
  maxPerTxn: number | null; // max vouchers redeemable in ONE booking (Hubble: 1); null = not stated
  minAmount?: number | null; // smallest and largest value of one any-amount card
  maxAmount?: number | null;
  paymentModes: string[] | null;
  redeemOn: string; // channel the GC pays on
  stackingNote: string | null;
  deepLink: string | null;
  confidence: number;
}

export interface SeatLine {
  klass: string; // seat class: CLASSIC | GOLD | RECLINER ...
  qty: number;
  base: number; // ₹ per seat
  fee: number; // convenience fee per seat, pre-GST
}

export interface ShowContext {
  channel: string;
  channelName?: string; // what to call it in the steps
  lines: SeatLine[]; // one entry per seat class booked (mixed classes supported)
  gstPct: number; // GST on convenience fee (18)
  processingFee?: number; // BMS adds ~₹20-30 when a bank offer is applied
  dayOfWeek?: number; // 0-6
}

export interface Profile {
  cards: string[]; // provider labels, e.g. ["ICICI|Rubyx"]
  memberships: string[];
  wallets?: string[]; // default: Amazon Pay + Paytm UPI are open to everyone
  spendGateMet?: boolean; // has the user met bank spend gates? DEFAULT FALSE (honest)
  usesThisMonth?: Record<string, number>; // offer id → redemptions used
}

export interface Stack {
  id: string;
  title: string;
  steps: string[];
  warnings: string[];
  gross: number;
  discountNow: number;
  payAtCheckout: number; // ₹ paid on the booking site (0 if GC covers it all)
  gcPurchase: number; // ₹ spent today buying discounted GCs
  outNow: number; // payAtCheckout + gcPurchase
  cashbackLater: number;
  effectiveLater: number;
  savingsPct: number;
  payWith: string | null; // payment instrument this stack rides on
  gcDealId: string | null;
  /** face value of the gift cards to buy, and each card's value (null = one card of that exact amount) */
  gcFace: number;
  gcCards: number[] | null;
  offerIds: string[];
}

/** Payment apps anyone can be assumed to have. */
export const DEFAULT_WALLETS = ["AMAZON_PAY", "PAYTM_UPI"];

// ---------- subtotal helpers ----------

export function subtotalBase(ctx: ShowContext): number {
  return ctx.lines.reduce((s, l) => s + l.qty * l.base, 0);
}
export function subtotalFees(ctx: ShowContext): number {
  return ctx.lines.reduce((s, l) => s + l.qty * l.fee, 0);
}
export function totalQty(ctx: ShowContext): number {
  return ctx.lines.reduce((s, l) => s + l.qty, 0);
}
export function grossOf(ctx: ShowContext): number {
  const fees = Math.round(subtotalFees(ctx));
  const feeGst = Math.round((fees * ctx.gstPct) / 100);
  return subtotalBase(ctx) + fees + feeGst;
}

// ---------- eligibility ----------

// BANK/WALLET offers bind to the payment instrument (you can only pay ONE way).
// PROMO codes, membership codes and points burns ride on top of any instrument.
export function isBound(o: Offer): boolean {
  return o.stackGroup === "BANK" || o.stackGroup === "WALLET";
}

/** null = offer applies; string = why it doesn't (surfaced in warnings). */
export function checkOffer(o: Offer, ctx: ShowContext, p: Profile): string | null {
  if (o.status !== "ACTIVE") return "inactive";
  if (o.validTill != null && o.validTill < Date.now()) return "expired";
  if (!o.channelScope.includes(ctx.channel)) return "wrong channel";
  if (o.daysOfWeek?.length && ctx.dayOfWeek != null && !o.daysOfWeek.includes(ctx.dayOfWeek)) return "wrong day";
  if (o.mov != null && subtotalBase(ctx) < o.mov) return `minimum ticket value ₹${o.mov} not met`;
  const qty = totalQty(ctx);
  if (o.minTickets != null && qty < o.minTickets) return `needs ${o.minTickets}+ tickets`;
  if (o.spendGate != null && p.spendGateMet !== true) return `spend-gate ₹${o.spendGate} not verified`;
  if (o.maxUsesPerMonth != null && (p.usesThisMonth?.[o.id] ?? 0) >= o.maxUsesPerMonth) return "monthly uses exhausted";
  switch (o.stackGroup) {
    case "BANK":
      if (!p.cards.some((c) => providerMatches(o.provider, c))) return "card not held";
      break;
    case "POINTS":
      // loyalty burns ride on a linked card (ICICI PAYBACK) or a plain membership
      if (!p.cards.some((c) => providerMatches(o.provider, c)) && !p.memberships.includes(o.provider))
        return "no linked card/membership";
      break;
    case "MEMBERSHIP":
      if (!p.memberships.includes(o.provider)) return "membership not held";
      break;
    case "WALLET":
      if (!(p.wallets ?? DEFAULT_WALLETS).includes(o.provider)) return "wallet not held";
      break;
    case "PROMO":
      break; // assume the user can enter the code
  }
  return null;
}

// ---------- discount math ----------

/** Rupees an offer pays back on a payment of `paid`. */
function cashbackOf(o: Offer, paid: number): number {
  if (o.kind === "CASHBACK") return Math.min(o.value, o.cap ?? o.value);
  if (o.kind === "CASHBACK_PCT") return Math.min(Math.round((paid * o.value) / 100), o.cap ?? Number.MAX_SAFE_INTEGER);
  return 0;
}

/** Cashback this stack really earns. A card or app can only refund money that
 *  went through it, so it is capped at what is paid at checkout, and nothing
 *  comes back if a voucher leaves less than the offer's minimum to pay. */
function cashbackFor(o: Offer, payAtCheckout: number, checkout: number, gross: number): number {
  if (!isBound(o)) return cashbackOf(o, gross);
  if (o.mov != null && payAtCheckout < checkout && payAtCheckout < o.mov) return 0;
  return Math.min(cashbackOf(o, payAtCheckout), payAtCheckout);
}

export function offerDelta(o: Offer, ctx: ShowContext): { now: number; later: number; warnings: string[] } {
  const warnings: string[] = [];
  const gross = grossOf(ctx);
  const sb = subtotalBase(ctx);
  let now = 0;
  let later = 0;

  switch (o.kind) {
    case "BOGO":
    case "BOGO_PERCENT": {
      // free (or reduced) ticket = the CHEAPEST seat in the booking, capped per seat
      const mdt = o.maxDiscountedTickets ?? 2;
      const pairs = Math.floor(Math.min(totalQty(ctx), mdt) / 2);
      const cheapest = Math.min(...ctx.lines.map((l) => l.base));
      const off = o.kind === "BOGO" ? cheapest : Math.round((cheapest * o.value) / 100);
      now = pairs * Math.min(off, o.cap ?? off);
      if (mdt < totalQty(ctx) && totalQty(ctx) > mdt)
        warnings.push(`${o.name}: discounts only ${mdt} of ${totalQty(ctx)} seats`);
      break;
    }
    case "FLAT": {
      now = Math.min(o.value, gross);
      if (now < o.value) warnings.push(`${o.name}: ₹${o.value - now} of the flat discount goes unused`);
      break;
    }
    case "PERCENT": {
      if (o.capUnit === "TICKET") {
        for (const l of ctx.lines)
          for (let i = 0; i < l.qty; i++) now += Math.min(Math.round((l.base * o.value) / 100), o.cap ?? Number.MAX_SAFE_INTEGER);
      } else {
        now = Math.min(Math.round((sb * o.value) / 100), o.cap ?? Number.MAX_SAFE_INTEGER);
      }
      break;
    }
    case "FEE_WAIVER": {
      const fees = Math.round(subtotalFees(ctx));
      now = fees + Math.round((fees * ctx.gstPct) / 100);
      break;
    }
    case "CASHBACK": {
      later = Math.min(o.value, o.cap ?? o.value);
      break;
    }
    case "CASHBACK_PCT": {
      later = cashbackOf(o, gross);
      break;
    }
  }
  return { now, later, warnings };
}

// ---------- GC planning (the layer the user already buys on UPI) ----------

// A gift card pays for seats only: published voucher terms exclude the booking
// fee and GST, and the rest say nothing.
export interface GcPlan {
  deal: GCDeal;
  face: number; // total voucher face value bought, never more than the seats
  cards: number[] | null; // fixed denominations picked; null = any amount
  cost: number; // cash paid to the GC vendor today
  uncovered: number; // part of the seat price the cards do not reach
  steps: string[];
  warnings: string[];
  outNow: number; // cost + uncovered
}

export interface GcPlans {
  full: GcPlan | null; // cheapest plan covering all the seats
  partial: GcPlan | null; // cheapest plan leaving part of them to pay
}

/** Some gift-card discounts are only open to holders of a card or app. */
export const gcNeeds = (d: GCDeal): string | null =>
  d.vendor.includes("HDFCSMARTBUY") ? "HDFC|*" : d.vendor === "CRED" ? "CRED_UPI" : null;

/** Zingoy and the like pay coins back later; that is not a price cut. */
export const paysLater = (d: GCDeal): boolean =>
  d.vendor === "ZINGOY" || /no instant discount|not an instant discount|cashback (?:credited )?later/i.test(d.stackingNote ?? "");

/** Voucher terms conflict, so a card is used with no other offer unless the
 *  seller says that kind of offer works with it. The offer's own `excludes`
 *  still wins. */
export function gcAllows(d: GCDeal, o: Offer): boolean {
  if ((o.excludes ?? []).includes("GC")) return false;
  const kind = o.stackGroup === "PROMO" ? "brand" : isBound(o) ? "(?:bank|card|payment app)" : null;
  return kind != null && new RegExp(`(?:stacks with|on top of|combinable with) ${kind} offers`, "i").test(d.stackingNote ?? "");
}

function canBuy(d: GCDeal, p: Profile): boolean {
  if (paysLater(d) || d.discountPct <= 0) return false;
  const need = gcNeeds(d);
  if (!need) return true;
  return need.includes("|") ? p.cards.some((c) => providerMatches(need, c)) : (p.wallets ?? DEFAULT_WALLETS).includes(need);
}

/** " by UPI or card"; nothing when the listing does not say. */
const payModes = (d: GCDeal) =>
  d.paymentModes?.length
    ? ` by ${d.paymentModes.map((m) => (m === "UPI" ? "UPI" : m === "NETBANKING" ? "net banking" : m.toLowerCase())).join(" or ")}`
    : "";

/** `needed` is the seat price a card may pay, without fee or GST. */
export function planGc(needed: number, deals: GCDeal[], channel: string): GcPlans {
  if (needed < 100) return { full: null, partial: null };
  let full: GcPlan | null = null;
  let partial: GcPlan | null = null;
  for (const d of deals) {
    if (d.redeemOn !== channel) continue;
    if (d.confidence < 60) continue;

    const steps: string[] = [];
    const warnings: string[] = [];
    let face = 0;
    let cost = 0;
    let uncovered = 0;
    let picked: number[] | null = null;

    if (d.customAmount) {
      const min = d.minAmount ?? 0;
      const max = d.maxAmount ?? Number.POSITIVE_INFINITY;
      if (needed < min) continue;
      const count = Math.min(d.maxPerTxn ?? Number.POSITIVE_INFINITY, Math.ceil(needed / max));
      face = Math.min(needed, count > 1 ? count * max : max);
      uncovered = needed - face;
      cost = Math.ceil((face * (100 - d.discountPct)) / 100);
      if (count > 1) {
        picked = Array.from({ length: count - 1 }, () => max);
        let last = face - max * (count - 1);
        if (last < min) {
          picked[count - 2] -= min - last;
          last = min;
        }
        picked.push(last);
      }
      const which = picked ? ` (${picked.map((x) => `₹${x}`).join(" + ")})` : "";
      const what = `Buy ${picked ? "" : "a "}₹${face} ${brandName(d.brand)} gift card${picked ? `s${which}` : ""} on ${vendorName(d.vendor)}`;
      const top = d.tiers?.[0];
      steps.push(
        top
          ? `${what}. Pay by ${top.method} and enter code ${top.code} for ${d.discountPct}% off: you pay ₹${cost}`
          : `${what} at ${d.discountPct}% off and pay ₹${cost}${payModes(d)}`,
      );
      const others = d.tiers?.slice(1).map((t) => `by ${t.method} it is ${t.pct}% (code ${t.code})`);
      if (others?.length) warnings.push(`${vendorName(d.vendor)}: paying ${others.join(", ")}`);
      if (d.minAmount == null && d.maxAmount == null)
        warnings.push(`We could not check the smallest or largest card ${vendorName(d.vendor)} sells`);
    } else {
      const denoms = [...(d.denominations ?? [])].sort((a, b) => b - a);
      if (!denoms.length) continue;
      const minDenom = denoms[denoms.length - 1];
      if (needed < minDenom) continue; // overbuying a GC for this booking is bad advice
      const maxCards = d.maxPerTxn ?? Number.POSITIVE_INFINITY;
      let remaining = needed;
      let cards = 0;
      picked = [];
      while (remaining >= minDenom && cards < maxCards) {
        const pick = denoms.find((x) => x <= remaining);
        if (!pick) break;
        picked.push(pick);
        face += pick;
        cost += (pick * (100 - d.discountPct)) / 100;
        cards++;
        remaining -= pick;
      }
      uncovered = remaining;
      cost = Math.ceil(cost);
      if (uncovered > 0 && cards >= maxCards)
        warnings.push(`${vendorName(d.vendor)}: at most ${maxCards} voucher per booking, pay the other ₹${uncovered} of the seat price at checkout`);
      const which = picked.length > 1 ? ` (${picked.map((x) => `₹${x}`).join(" + ")})` : "";
      steps.push(`Buy ₹${face} of ${brandName(d.brand)} gift cards${which} on ${vendorName(d.vendor)} at ${d.discountPct}% off and pay ₹${cost}${payModes(d)}`);
    }
    if (/^(PVR|INOX)$/.test(d.brand)) warnings.push("Some PVR vouchers also exclude 3D charges");
    const caveats = gcCaveats(d);
    if (caveats.length) warnings.push(`${vendorName(d.vendor)}: ${caveats.join("; ")}`);

    const plan: GcPlan = { deal: d, face, cards: picked, cost, uncovered, steps, warnings, outNow: cost + uncovered };
    if (plan.uncovered === 0) {
      if (!full || plan.outNow < full.outNow) full = plan;
    } else if (!partial || plan.outNow < partial.outNow) {
      partial = plan;
    }
  }
  return { full, partial };
}

// ---------- stack enumeration ----------

interface Combo {
  picked: Offer[];
  discountNow: number;
  warnings: string[];
  boundOffer: Offer | null;
}

export function solve(ctx: ShowContext, offers: Offer[], gcDeals: GCDeal[], profile: Profile): Stack[] {
  const gross = grossOf(ctx);
  const eligible: Offer[] = [];
  for (const o of offers) if (checkOffer(o, ctx, profile) == null) eligible.push(o);

  const bound = eligible.filter(isBound);
  const unbound = eligible.filter((o) => !isBound(o));
  const memberships = unbound.filter((o) => o.stackGroup === "MEMBERSHIP");
  const promos = unbound.filter((o) => o.stackGroup === "PROMO");
  const points = unbound.filter((o) => o.stackGroup === "POINTS");

  const combos: Combo[] = [];
  for (const b of [null, ...bound]) {
    for (const m of [null, ...memberships]) {
      for (const pr of [null, ...promos]) {
        for (const pt of [null, ...points]) {
          const picked = [b, m, pr, pt].filter(Boolean) as Offer[];
          // exclusivity: any picked offer excluding another picked offer's group kills the combo
          const conflict = picked.some((p) =>
            (p.excludes ?? []).some((ex) => ex !== "GC" && picked.some((q) => q !== p && q.stackGroup === ex)),
          );
          if (conflict) continue;

          const warnings: string[] = [];
          let discountNow = 0;
          for (const o of picked) {
            const d = offerDelta(o, ctx);
            discountNow += d.now;
            warnings.push(...d.warnings);
            const note = humanNote(o.notes);
            if (note) warnings.push(`${o.name}: ${note}`);
          }
          combos.push({ picked, discountNow, warnings, boundOffer: b });
        }
      }
    }
  }

  const buyable = gcDeals.filter((d) => canBuy(d, profile));
  const stacks: Stack[] = [];
  for (const combo of combos) {
    const procFee = combo.boundOffer?.stackGroup === "BANK" && ctx.channel === "BMS" ? ctx.processingFee ?? 20 : 0;
    const checkout = Math.max(0, gross - combo.discountNow) + procFee;

    const warnings = [...combo.warnings];
    if (procFee) warnings.push(`BookMyShow adds about ₹${procFee} processing fee when a card offer is applied`);
    if (combo.picked.some((p) => p.spendGate != null))
      warnings.push("This assumes you have met the card's spend requirement. Check your statement before relying on it.");

    const push = (outNow: number, payAtCheckout: number, gc: GcPlan | null, extra: string[]) => {
      const s = mkStack(ctx, gross, combo, checkout, outNow, payAtCheckout, gc, [...warnings, ...extra]);
      if (s) stacks.push(s);
    };

    // variant A: pay directly
    push(checkout, checkout, null, []);

    // variant B: pay the seats with a discounted GC, only with offers its terms allow
    const usable = buyable.filter((d) => combo.picked.every((o) => gcAllows(d, o)));
    const waived = combo.picked.some((o) => o.kind === "FEE_WAIVER");
    const seats = subtotalBase(ctx) - (waived ? 0 : combo.discountNow);
    const { full, partial } = planGc(Math.max(0, Math.min(checkout, seats)), usable, ctx.channel);
    const plan = full && partial ? (partial.outNow < full.outNow ? partial : full) : (full ?? partial);
    if (!plan) continue;
    const payAtCheckout = checkout - plan.face;
    // a card or app offer only fires if that instrument still pays something
    if (combo.boundOffer && payAtCheckout <= 0) continue;
    const verify = combo.boundOffer
      ? [`verify T&C: check that ${combo.boundOffer.name} still applies when part of the bill is paid by voucher`]
      : [];
    push(plan.cost + payAtCheckout, payAtCheckout, plan, [...verify, ...plan.warnings]);
  }

  stacks.sort((a, b) => a.effectiveLater - b.effectiveLater || a.steps.length - b.steps.length);
  return stacks;
}

/** null when the route would list a cashback offer that pays nothing. */
function mkStack(
  ctx: ShowContext,
  gross: number,
  combo: Combo,
  checkout: number,
  outNow: number,
  payAtCheckout: number,
  gc: GcPlan | null,
  warnings: string[],
): Stack | null {
  const qty = totalQty(ctx);
  // in the order a person does them: buy the voucher, apply offers, book
  const steps: string[] = [...(gc?.steps ?? [])];
  let cashback = 0;
  for (const o of combo.picked) {
    if (o.kind === "CASHBACK" || o.kind === "CASHBACK_PCT") {
      const back = cashbackFor(o, payAtCheckout, checkout, gross);
      if (back <= 0) return null;
      cashback += back;
      steps.push(
        isBound(o)
          ? `Pay with ${payLabel(o.provider)} to get ₹${back} cashback later`
          : `Use ${o.name}, worth ₹${back} back later`,
      );
    } else {
      const code = o.code ? ` (code ${o.code})` : "";
      steps.push(isBound(o) ? `Pay with ${payLabel(o.provider)} and apply ${o.name}${code}` : `Apply ${o.name}${code}`);
    }
  }
  const cashbackLater = Math.min(cashback, outNow);
  const effectiveLater = outNow - cashbackLater;
  const payWith = combo.boundOffer ? payLabel(combo.boundOffer.provider) : null;
  const channel = ctx.channelName ?? CHANNEL_NAME[ctx.channel] ?? "the booking site";
  if (gc) {
    steps.push(`Book on ${channel} and pay ₹${gc.face} of the seat price with the gift card`);
    const fees = payAtCheckout - gc.uncovered; // booking fee, GST, any card processing fee
    if (payAtCheckout > 0) {
      const what = [
        gc.uncovered > 0 ? `₹${gc.uncovered} of the seat price` : null,
        fees > 0 ? `₹${fees} booking fee and GST, which gift cards do not cover` : null,
      ].filter(Boolean).join(" and ");
      steps.push(`Pay the other ₹${payAtCheckout} ${payWith ? `with ${payWith}` : "by card or UPI"}: ${what}`);
    }
  }
  return {
    id: `${ctx.channel}|${combo.picked.map((p) => p.id).join("+")}|${gc?.deal.id ?? "nogc"}`,
    title: `${channel} · ${qty} ticket${qty > 1 ? "s" : ""}${gc ? " + gift card" : ""}${payWith ? ` · pay with ${payWith}` : ""}`,
    steps: steps.length ? steps : [`Book directly on ${channel} and pay`],
    warnings: [...new Set(warnings)],
    gross,
    discountNow: combo.discountNow,
    payAtCheckout,
    payWith,
    gcPurchase: gc?.cost ?? 0,
    outNow,
    cashbackLater,
    effectiveLater,
    savingsPct: gross > 0 ? Math.round(((gross - effectiveLater) / gross) * 1000) / 10 : 0,
    gcDealId: gc?.deal.id ?? null,
    gcFace: gc?.face ?? 0,
    gcCards: gc?.cards ?? null,
    offerIds: combo.picked.map((p) => p.id),
  };
}

// ---------- DB row mappers ----------

export function offerFromRow(r: {
  id: string; name: string; provider: string; kind: string; value: number; cap: number | null;
  capUnit?: string | null; mov?: number | null; maxDiscountedTickets?: number | null;
  minTickets: number | null; maxUsesPerMonth: number | null; spendGate: number | null;
  daysOfWeek: number[] | null; channelScope: string[]; code: string | null; stackGroup: string;
  excludes: string[] | null; notes: string | null; tncUrl: string | null; sourceUrl: string | null;
  confidence: number; validTill: number | null; status: string;
}): Offer {
  return {
    ...r,
    kind: r.kind as OfferKind,
    stackGroup: r.stackGroup as StackGroup,
    capUnit: (r.capUnit as CapUnit) ?? "TXN",
    mov: r.mov ?? null,
    maxDiscountedTickets: r.maxDiscountedTickets ?? null,
  };
}

export function gcFromRow(r: {
  id: string; vendor: string; brand: string; discountPct: number; denominations: number[] | null;
  customAmount: number | boolean; usageType: string; maxPerTxn?: number | null; paymentModes: string[] | null;
  redeemOn: string; stackingNote: string | null; deepLink: string | null; confidence: number;
  tiers?: GCDeal["tiers"];
  minAmount?: number | null; maxAmount?: number | null;
}): GCDeal {
  return { ...r, customAmount: !!r.customAmount, usageType: r.usageType as GCDeal["usageType"], maxPerTxn: r.maxPerTxn ?? null };
}
