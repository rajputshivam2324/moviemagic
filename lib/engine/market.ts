// Prices a seat selection on each place it can be booked and says which
// discounts work there. Pure and client-safe: the show page runs it in the
// browser and the server runs the same code for listings, so they cannot differ.
import { isConfirmed, mayLead } from "./confirmed";
import { checkOffer, gcNeeds, grossOf, paysLater, solve, subtotalBase, DEFAULT_WALLETS, type GCDeal, type Offer, type Profile, type ShowContext, type Stack } from "./solver";
import { providerMatches } from "./provider";
import { brandName, gcCaveats, providerLabel, titleCase, vendorName } from "../labels";
import { dateIST, inr } from "../format";
import type { FlowGc, FlowPayload, FlowStack, Medium, MediumId, OfferLine, PayloadGc } from "../data/flow-types";

export interface Line {
  name: string; // seat class
  base: number; // ₹ a seat
  qty: number;
}

/** Booking fee a ticket, before GST. */
export const feeFor = (m: Medium, base: number): number =>
  m.feeFlat ?? Math.min(Math.round((base * (m.feePct ?? 0)) / 100), m.feeCap ?? Number.MAX_SAFE_INTEGER);

// ---------- words ----------

/** A scraped offer name made fit to print. */
export function cleanName(name: string): string {
  const s = name
    .replace(/\s*\|\s*/g, ": ")
    .replace(/\*/g, "")
    .replace(/\bRs\.?\s*(?=\d)/gi, "₹")
    .replace(/\/-/g, "")
    .replace(/\s*-\s*(?=Buy\b|Get\b)/g, ": ")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const letters = s.replace(/[^A-Za-z]/g, "");
  return letters.length > 8 && letters.replace(/[^A-Z]/g, "").length / letters.length > 0.7 ? titleCase(s.toUpperCase()) : s;
}

export function perkText(o: Offer): string {
  const upTo = o.cap ? `, up to ${inr(o.cap)}${o.capUnit === "TICKET" ? " a ticket" : ""}` : "";
  switch (o.kind) {
    case "BOGO": return `Buy 1 get 1${upTo}`;
    case "BOGO_PERCENT": return `${o.value}% off the 2nd ticket${upTo}`;
    case "PERCENT": return `${o.value}% off${upTo}`;
    case "CASHBACK_PCT": return `${o.value}% cashback${upTo}`;
    case "FLAT": return `${inr(o.value)} off`;
    case "CASHBACK": return `${inr(o.value)} cashback`;
    case "FEE_WAIVER": return "Convenience fee waived";
  }
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const list = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : (words[0] ?? ""));

const STALE_MS = 14 * 86_400_000; // the same age at which a gift-card price is dropped

/** "Thu, 12 Nov" when we have not confirmed the offer for a while, else null. */
function oldCheck(o: Offer & { lastVerified?: number | null }): string | null {
  return o.lastVerified != null && Date.now() - o.lastVerified > STALE_MS ? dateIST(o.lastVerified) : null;
}

/** The conditions of an offer as short facts. */
export function termsOf(o: Offer): string[] {
  const t: string[] = isConfirmed(o) ? [] : ["Reported, not confirmed by the bank"];
  if (o.mov) t.push(`Min ${inr(o.mov)}`);
  if (o.minTickets && o.minTickets > 1) t.push(`${o.minTickets}+ tickets`);
  if (o.kind.startsWith("BOGO")) t.push(`Up to ${o.maxDiscountedTickets ?? 2} seats`);
  if (o.maxUsesPerMonth === 1) t.push("Once a month");
  else if (o.maxUsesPerMonth) t.push(`${o.maxUsesPerMonth} times a month`);
  if (o.daysOfWeek?.length) t.push(`${list(o.daysOfWeek.map((d) => WEEKDAYS[d]))} only`);
  if (o.spendGate) t.push(`Needs ${inr(o.spendGate)} spend first`);
  if (o.excludes?.includes("GC")) t.push("Not with gift cards");
  const old = oldCheck(o);
  if (old) t.push(`Last checked ${old}`);
  return t;
}

/** "ICICI Rubyx: 25% off", "Paytm UPI: ₹100 cashback", "code APP100". */
function offerShort(o: Offer): string {
  if (o.stackGroup === "PROMO") return o.code ? `code ${o.code}` : cleanName(o.name);
  const perk = perkText(o).split(",")[0];
  return `${providerLabel(o.provider)}: ${/^Buy/.test(perk) ? perk.toLowerCase() : perk}`;
}

type Book = { offers: Offer[]; gcDeals: PayloadGc[] };

function parts(s: Stack, p: Book): string[] {
  const d = s.gcDealId ? p.gcDeals.find((x) => x.id === s.gcDealId) : undefined;
  const gc = d ? [`${vendorName(d.vendor)} ${brandName(d.brand)} gift card at ${d.discountPct}% off`] : [];
  return [...gc, ...s.offerIds.flatMap((id) => p.offers.filter((o) => o.id === id)).map(offerShort)];
}

/** "Woohoo PVR gift card at 21% off", or "Counter price". */
export const howText = (s: Stack, p: Book): string => parts(s, p).join(" + ") || "Counter price";

/** What to buy for a route that uses a gift card. */
function gcFacts(s: Stack, p: FlowPayload): FlowGc | null {
  const d = s.gcDealId ? p.gcDeals.find((x) => x.id === s.gcDealId) : undefined;
  if (!d) return null;
  return {
    vendor: vendorName(d.vendor),
    brand: brandName(d.brand),
    discountPct: d.discountPct,
    face: s.gcFace,
    cards: s.gcCards,
    cost: s.gcPurchase,
    uncovered: s.payAtCheckout,
    leftover: 0, // the solver never buys more than the bill
    leftoverKept: d.usageType === "UNCLEAR" ? null : d.usageType === "MULTI",
    url: d.url,
    usageType: d.usageType,
    oneCardPerTxn: d.maxPerTxn === 1,
    maxPerBooking: d.maxPerTxn,
    paymentModes: d.tiers?.[0] ? [d.tiers[0].method.toUpperCase()] : d.paymentModes?.length ? d.paymentModes : null,
    code: d.tiers?.[0]?.code ?? null,
  };
}

function toFlowStack(s: Stack, p: FlowPayload, m: Medium, lines: Line[]): FlowStack {
  const words = parts(s, p);
  const saved = s.gross - s.effectiveLater;
  const offers = s.offerIds.flatMap((id) => p.offers.filter((o) => o.id === id));
  const fees = Math.round(lines.reduce((t, l) => t + l.qty * feeFor(m, l.base), 0));
  const gc = gcFacts(s, p);
  const tips = placeTips(m, p.gcDeals.find((d) => d.id === s.gcDealId));
  const unchecked = offers.flatMap((o) => {
    const old = oldCheck(o);
    return [
      ...(isConfirmed(o) ? [] : [`${cleanName(o.name)} is reported, not confirmed by the bank.`]),
      ...(old ? [`We last checked ${cleanName(o.name)} on ${old}. Check it is still running.`] : []),
    ];
  });
  const estimates = [
    m.note ?? (m.confirmed ? null : `We have not confirmed that ${m.label} sells this cinema.`),
    m.priceIsEstimate && !m.counter ? `The seat price was seen on District. Check it on ${m.label}.` : null,
    m.feeIsEstimate && !m.counter
      ? `The booking fee on ${m.label} is our estimate (${inr(fees)} ${m.feeInclGst ? "with" : "before"} GST on this booking). Check the total before paying.`
      : null,
  ].filter((x): x is string => !!x);
  return {
    id: s.id,
    headline: !words.length ? "Counter price, no offer applies" : saved > 0 ? `Save ${inr(saved)} with ${words.join(" + ")}` : words.join(" + "),
    summary: howText(s, p),
    // a voucher bought for the wrong amount loses money, and our fee is an estimate
    steps: [
      ...(m.counter
        ? counterSteps(s)
        : s.gcDealId && (m.feeIsEstimate || m.priceIsEstimate)
          ? [`Start the booking on ${m.label} and check the price before buying the card (we expect ${inr(subtotalBase(context(p, m, lines)))} for seats, ${inr(grossOf(context(p, m, lines)))} in all)`, ...s.steps]
          : s.steps),
      ...tips,
    ],
    tips,
    warnings: [...unchecked, ...estimates, ...s.warnings.map(cleanName)],
    payAtCheckout: s.payAtCheckout,
    gcPurchase: s.gcPurchase,
    outNow: s.outNow,
    cashbackLater: s.cashbackLater,
    effectiveLater: s.effectiveLater,
    savingsPct: s.savingsPct,
    payWith: s.payWith,
    offerIds: s.offerIds,
    gc,
    offers: offers.map((o) => ({ name: cleanName(o.name), kind: o.kind, code: o.code, url: o.sourceUrl, tncUrl: o.tncUrl })),
  };
}

/** What to look for on the payment page of this place. */
function placeTips(m: Medium, d: PayloadGc | undefined): string[] {
  if (m.id === "PVR_DIRECT")
    return [
      ...(d ? [`On PVR's payment page choose "${d.vendor.startsWith("GYFTR") ? "Gyftr" : "Gift Card"}" and enter the card number and PIN. A gift card is not refunded if you cancel`] : []),
      "PVR adds a ₹2 a ticket donation by default. Press Remove if you do not want to give it",
    ];
  if (m.id === "CHAIN_SITE" && d?.brand === "CINEPOLIS")
    return [`Open the "Gift Card" tab on the payment page. It takes one card a booking, on the website or app only`];
  return [];
}

/** At a counter there is nothing to book online: buy the card, ask, pay. */
function counterSteps(s: Stack): string[] {
  return [
    ...s.steps.filter((x) => x.startsWith("Buy ")),
    "Go to the cinema's PVR counter and ask for the total before paying. Seats can sell out before you arrive",
    s.gcDealId
      ? `Pay ${inr(s.gcFace)} with the gift card${s.payAtCheckout > 0 ? ` and the other ${inr(s.payAtCheckout)} by card, UPI or cash` : ""}`
      : "Pay at the counter",
  ];
}

// ---------- pricing ----------

function context(p: FlowPayload, m: Medium, lines: Line[]): ShowContext {
  return {
    channel: m.id,
    channelName: m.label,
    lines: lines.map((l) => ({ klass: l.name, qty: l.qty, base: l.base, fee: feeFor(m, l.base) })),
    gstPct: m.feeInclGst ? 0 : p.gstPct,
    processingFee: 20, // the solver applies it only to BookMyShow card offers
    dayOfWeek: p.weekday,
  };
}

/** What the visitor pays with no offer at all, and the best they can do, across
 *  the mediums we know sell this cinema. Every headline price comes from here.
 *  `lines` needs at least one ticket. */
export function bestRoute(p: FlowPayload, lines: Line[]): { medium: Medium; counter: number; effective: number; stack: Stack } {
  let best: { medium: Medium; stack: Stack } | null = null;
  let counter = Infinity;
  for (const medium of p.mediums) {
    if (!medium.confirmed) continue;
    const ctx = context(p, medium, lines);
    counter = Math.min(counter, grossOf(ctx));
    const stack = solve(ctx, p.offers.filter(mayLead), p.gcDeals, p.profile)[0];
    if (!best || stack.effectiveLater < best.stack.effectiveLater) best = { medium, stack };
  }
  if (!best) throw new Error("no confirmed medium"); // District always is
  return { ...best, counter, effective: best.stack.effectiveLater };
}

/** bestRoute() with the route ready to show: the show page's default. */
export function headlineOn(p: FlowPayload, lines: Line[]): { medium: Medium; counter: number; effective: number; stack: FlowStack } {
  const r = bestRoute(p, lines);
  return { ...r, stack: toFlowStack(r.stack, p, r.medium, lines) };
}

/** Does the visitor already hold what this offer asks for? */
function holds(provider: string, group: Offer["stackGroup"], profile: Profile): boolean {
  if (group === "WALLET") return (profile.wallets ?? DEFAULT_WALLETS).includes(provider);
  if (group === "MEMBERSHIP") return profile.memberships.includes(provider);
  const card = profile.cards.some((c) => providerMatches(provider, c));
  return group === "POINTS" ? card || profile.memberships.includes(provider) : card;
}

/** The profile of someone who also holds this, to price what it would save. */
function grant(provider: string, group: Offer["stackGroup"], profile: Profile): Profile {
  if (group === "PROMO" || holds(provider, group, profile)) return profile;
  if (group === "WALLET") return { ...profile, wallets: [...(profile.wallets ?? DEFAULT_WALLETS), provider] };
  if (group === "BANK") return { ...profile, cards: [...profile.cards, provider] };
  return { ...profile, memberships: [...profile.memberships, provider] };
}

function whyNot(o: Offer, ctx: ShowContext, profile: Profile): string {
  const reason = checkOffer(o, ctx, profile);
  const qty = ctx.lines.reduce((t, l) => t + l.qty, 0);
  if (reason === "wrong day") return `${list((o.daysOfWeek ?? []).map((d) => WEEKDAYS[d]))} only`;
  if (reason?.startsWith("minimum")) return `Minimum ${inr(o.mov!)}`;
  if (o.minTickets != null && qty < o.minTickets) return `Needs ${o.minTickets} tickets`;
  if (reason?.startsWith("spend-gate")) return `Only after ${inr(o.spendGate!)} spend on the card`;
  if (reason === "monthly uses exhausted") return "Already used this month";
  if (reason) return "No longer running";
  if (o.kind.startsWith("BOGO") && qty < 2) return "Needs 2 tickets";
  return "Saves nothing on these seats";
}

/** One medium for one seat selection: the counter price, the best route there,
 *  and every discount of that medium judged on its own. */
export function priceOn(p: FlowPayload, mediumId: MediumId, lines: Line[]): { counter: number; best: FlowStack; offers: OfferLine[] } {
  const m = p.mediums.find((x) => x.id === mediumId);
  if (!m) throw new Error(`not a medium of this show: ${mediumId}`);
  const chosen = lines.filter((l) => l.qty > 0);
  const ctx = context(p, m, chosen);
  const counter = grossOf(ctx);
  // nothing picked: nothing to discount
  const run = (offers: Offer[], gcDeals: GCDeal[], profile: Profile) => solve(ctx, chosen.length ? offers : [], chosen.length ? gcDeals : [], profile);
  const flow = (s: Stack) => toFlowStack(s, p, m, chosen);
  const leading = p.offers.filter(mayLead);
  const best = flow(run(leading, p.gcDeals, p.profile)[0]);
  // a route that assumes one extra card must not quietly use others on it, and
  // a route never leans on an offer the visitor did not pick and we only heard of
  const usable = leading.filter((o) => checkOffer(o, ctx, p.profile) == null);

  const found: OfferLine[] = [];
  for (const o of p.offers) {
    if (!o.channelScope.includes(mediumId) || !chosen.length) continue;
    const granted = grant(o.provider, o.stackGroup, p.profile);
    const alone = run([o], [], granted).find((s) => s.offerIds.includes(o.id));
    const saves = alone ? Math.max(0, counter - alone.effectiveLater) : 0;
    const route = saves ? run([...usable.filter((u) => u.id !== o.id), o], p.gcDeals, granted).find((s) => s.offerIds.includes(o.id)) : undefined;
    const isPromo = o.stackGroup === "PROMO";
    const open = isPromo || (o.stackGroup === "WALLET" && DEFAULT_WALLETS.includes(o.provider));
    found.push({
      id: o.id,
      type: "offer",
      name: cleanName(o.name),
      who: isPromo ? "Anyone" : providerLabel(o.provider),
      access: isPromo || holds(o.provider, o.stackGroup, p.profile) ? (open ? "anyone" : "yours") : "needs",
      perk: perkText(o),
      code: o.code,
      saves,
      cashback: o.kind === "CASHBACK" || o.kind === "CASHBACK_PCT",
      works: saves > 0,
      confirmed: isConfirmed(o),
      leads: mayLead(o),
      whyNot: saves > 0 ? null : whyNot(o, ctx, granted),
      terms: termsOf(o),
      sourceUrl: o.sourceUrl,
      stack: route ? flow(route) : null,
      gc: null,
    });
  }

  for (const d of p.gcDeals) {
    if (d.redeemOn !== mediumId || !chosen.length || paysLater(d)) continue;
    const need = gcNeeds(d);
    const group = need?.includes("|") ? "BANK" : "WALLET";
    const granted = need ? grant(need, group, p.profile) : p.profile;
    const alone = run([], [d], granted).find((s) => s.gcDealId === d.id);
    const saves = alone ? Math.max(0, counter - alone.effectiveLater) : 0;
    const route = saves ? run(usable, [d], granted).find((s) => s.gcDealId === d.id) : undefined;
    const smallest = d.customAmount || !d.denominations?.length ? 0 : Math.min(...d.denominations);
    found.push({
      id: d.id,
      type: "gift-card",
      name: `${vendorName(d.vendor)} ${brandName(d.brand)} gift card`,
      who: need ? providerLabel(need) : "Anyone",
      access: !need ? "anyone" : holds(need, group, p.profile) ? "yours" : "needs",
      perk: `${d.discountPct}% off`,
      code: null,
      saves,
      cashback: false,
      works: saves > 0,
      confirmed: true, // read from the seller's own page
      leads: true,
      whyNot: saves > 0 ? null : smallest > subtotalBase(ctx) ? `Smallest card is ${inr(smallest)}` : "Saves nothing on these seats",
      terms: ["Pays for seats only, not the booking fee or GST", ...gcCaveats(d).map((c) => c[0].toUpperCase() + c.slice(1)), "Bought before you book"],
      sourceUrl: d.url,
      stack: route ? flow(route) : null,
      gc: saves && alone ? gcFacts(alone, p) : null,
    });
  }

  found.sort((a, b) => Number(b.works) - Number(a.works) || Number(b.confirmed) - Number(a.confirmed) || b.saves - a.saves || a.name.localeCompare(b.name));
  return { counter, best, offers: found };
}
