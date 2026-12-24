// Acceptance scenario: two tickets for Avengers: Doomsday in Delhi NCR, for four
// people. Real shows from the database, only read; no seller is contacted. Run: npm run -s test:budget [-- 500]   (the budget in ₹)
// Only reads DATABASE_URL.
process.env.LIVE_FETCH = "off";
globalThis.fetch = (async (url: unknown) => {
  throw new Error(`the scenario tried to reach ${url}`);
}) as typeof fetch;

const { getFilm, getShow } = await import("../lib/data/site");
const { cityListings } = await import("../lib/data/shows");
const { headlineOn, priceOn, feeFor } = await import("../lib/engine/market");
const { solve } = await import("../lib/engine/solver");
const { bookableDays, dayKeyIST, timeIST } = await import("../lib/format");
import type { FlowPayload, FlowStack, Medium } from "../lib/data/flow-types";

const QTY = 2;
const BUDGET = Number(process.argv[2]) || 500;
const PEOPLE = [
  { who: "No cards", cards: [] as string[] },
  { who: "ICICI Coral card", cards: ["ICICI|Coral"] },
  { who: "HDFC Regalia card", cards: ["HDFC|Regalia"] },
  { who: "Visa Infinite card", cards: ["Visa|Infinite"] },
];
// the same shows from one run to the next, while they are still stored
const SHOWS = ["9cd813bf70fd4034611be6c5", "be9875ae6240a48f8ae43fa2", "b9cbc3ea9857dd935d3ed892"];
// worked out here rather than asked of the code under test
const OFFICIAL = /(^|\.)(pvrcinemas\.com|district\.in|bookmyshow\.com|icici\.bank\.in|idfcfirst\.bank\.in|visa\.co\.in|timesprime\.com|cinepolisindia\.com)$/;
const official = (o: FlowPayload["offers"][number]) => OFFICIAL.test(new URL(o.sourceUrl!).hostname);
// Visa names no cinemas, so its offers are listed but never set the price
const sure = (o: FlowPayload["offers"][number]) => official(o) && !o.provider.startsWith("Visa|");
const wallet = (cards: string[]) => ({ cards, memberships: [], wallets: ["AMAZON_PAY", "PAYTM_UPI"], spendGateMet: false, uses: { month: "", counts: {} } });

let fail = 0;
let checked = 0;
const must = (cond: boolean, what: string, detail: unknown = "") => {
  checked++;
  if (cond) return;
  if (fail++ < 8) console.error(`  FAIL ${what}`, detail);
};

// ---- what a person can use, worked out here rather than asked of the code under test ----
const bankOf = (card: string) => card.split("|")[0];
const mayUseOffer = (o: FlowPayload["offers"][number], cards: string[]) =>
  o.stackGroup === "PROMO" ||
  (o.stackGroup === "WALLET" && ["AMAZON_PAY", "PAYTM_UPI"].includes(o.provider)) ||
  (o.stackGroup === "BANK" && cards.some((c) => bankOf(o.provider) === bankOf(c) && (o.provider.endsWith("|*") || o.provider === c)));
const mayBuy = (d: FlowPayload["gcDeals"][number], cards: string[]) =>
  d.vendor === "CRED" || d.vendor === "ZINGOY" ? false : d.vendor.includes("HDFCSMARTBUY") ? cards.some((c) => bankOf(c) === "HDFC") : true;

function checkRoute(p: FlowPayload, m: Medium, base: number, counter: number, s: FlowStack, cards: string[], label: string) {
  const fee = feeFor(m, base) * QTY;
  const gc = s.gc;
  must(counter === base * QTY + fee + (m.feeInclGst ? 0 : Math.round(fee * 0.18)), `${label}: counter price is seats + fee + GST`, [counter, base, fee]);
  if (m.id === "CHAIN_SITE" && m.label === "Cinepolis") {
    must(fee === 69, `${label}: Cinepolis charges ₹69 all in for two`, fee);
    must(!gc || !gc.cards || gc.cards.length === 1, `${label}: one gift card a booking on Cinepolis`, gc);
  }
  if (m.counter) must(fee === 0, `${label}: no fee assumed at the counter`, fee);
  must(s.effectiveLater === s.outNow - s.cashbackLater && s.outNow === s.payAtCheckout + s.gcPurchase, `${label}: total adds up`, s);
  must(s.effectiveLater <= counter && s.effectiveLater > 0, `${label}: never dearer than the counter`, [s.effectiveLater, counter]);
  if (gc) {
    must(gc.cost === s.gcPurchase && Math.abs(gc.cost - gc.face * (1 - gc.discountPct / 100)) < 1, `${label}: card price is face less the discount`, gc);
    must(gc.face <= base * QTY && gc.leftover === 0, `${label}: a gift card pays for seats only`, [gc.face, base * QTY]);
    must(gc.uncovered === s.payAtCheckout && gc.face + gc.uncovered <= counter + 20 && s.payAtCheckout >= fee, `${label}: fee and GST are paid separately`, gc);
    must(s.offerIds.every((id) => p.offers.find((o) => o.id === id)!.stackGroup === "PROMO"), `${label}: no card or app offer on a gift card`, s.offerIds);
    const deal = p.gcDeals.find((d) => s.id.endsWith(`|${d.id}`))!;
    must(mayBuy(deal, cards), `${label}: can buy that card`, deal.id);
    if (gc.cards) {
      must(gc.cards.reduce((a, b) => a + b, 0) === gc.face, `${label}: cards add up to the face value`, gc);
      must(gc.cards.every((c) => (deal.customAmount ? c >= (deal.minAmount ?? 0) && c <= (deal.maxAmount ?? Infinity) : deal.denominations!.includes(c))), `${label}: each card can be bought`, gc);
    }
  }
  for (const id of s.offerIds) must(mayUseOffer(p.offers.find((o) => o.id === id)!, cards), `${label}: uses only what they hold`, id);
}

/** Every place for one show: the ones we know sell it first, cheapest first. */
function options(p: FlowPayload, cards: string[], label: string) {
  const { base, name } = p.classes[0];
  const lines = [{ name, base, qty: QTY }];
  const out = p.mediums.map((m) => {
    const r = priceOn(p, m.id, lines);
    checkRoute(p, m, base, r.counter, r.best, cards, `${label} ${m.id}`);
    for (const o of r.offers) if (o.stack) must(o.saves > 0 && o.saves <= r.counter, `${label} ${m.id}: a listed saving is real`, [o.name, o.saves]);
    for (const id of r.best.offerIds) must(sure(p.offers.find((o) => o.id === id)!), `${label} ${m.id}: the best route uses only confirmed offers`, id);
    for (const o of r.offers) if (o.type === "offer") must(o.confirmed === official(p.offers.find((x) => x.id === o.id)!), `${label} ${m.id}: confirmed flag`, o.name);
    return { m, ...r };
  });
  out.sort((a, b) => Number(b.m.confirmed) - Number(a.m.confirmed) || a.best.effectiveLater - b.best.effectiveLater);
  const head = headlineOn(p, lines);
  must(head.medium.id !== "PVR_COUNTER", `${label}: the counter route is never the headline`);
  const confirmed = out.filter((o) => o.m.confirmed);
  must(out[0].m.confirmed && out[0].best.effectiveLater === Math.min(...confirmed.map((o) => o.best.effectiveLater)) && head.effective === out[0].best.effectiveLater, `${label}: first option is the cheapest confirmed one`);
  // the same answer with everything they lack taken out of the data altogether
  const independent = Math.min(
    ...p.mediums.filter((m) => m.confirmed).map((m) =>
      solve(
        { channel: m.id, lines: [{ klass: name, qty: QTY, base, fee: feeFor(m, base) }], gstPct: m.feeInclGst ? 0 : 18, processingFee: 20, dayOfWeek: p.weekday },
        p.offers.filter((o) => mayUseOffer(o, cards) && sure(o)), p.gcDeals.filter((d) => mayBuy(d, cards)), p.profile,
      )[0].effectiveLater,
    ),
  );
  must(independent === head.effective, `${label}: nothing unheld is in the price`, [independent, head.effective]);
  return { out, lines };
}

// ---------- which day ----------
const all = await cityListings("delhi-ncr", ["avengers-doomsday-english", "avengers-doomsday-hindi"]);
const day = bookableDays().find((d) => all.filter((l) => dayKeyIST(l.startsAt) === d).length >= 50);
if (!day) {
  console.error("no Avengers: Doomsday shows stored for the coming week: run npm run ingest first");
  process.exit(1);
}
console.log(`Avengers: Doomsday, Delhi NCR, ${day}, ${QTY} tickets, budget ₹${BUDGET}`);

for (const person of PEOPLE) {
  const film = (await getFilm("avengers-doomsday", { qty: QTY, city: "delhi-ncr", day }, wallet(person.cards)))!;
  const chips = film.cinemas.flatMap((c) => c.shows.map((s) => ({ ...s, cinema: c.name }))).filter((s) => s.effective !== null);
  const cheapest = (match: RegExp) => chips.filter((c) => match.test(c.cinema)).sort((a, b) => a.effective! - b.effective! || a.startsAt - b.startsAt)[0];
  console.log(`\n================ ${person.who} ================`);
  console.log(`${chips.length} priced shows. Within ₹${BUDGET}: ${chips.filter((c) => c.counter! <= BUDGET).length} at the counter, ${chips.filter((c) => c.effective! <= BUDGET).length} with the best route.`);
  // every film page price, against the pricing of its own show page
  for (const c of chips) {
    const data = (await getShow(c.showId, wallet(person.cards)))!;
    const { out } = options(data.payload, person.cards, `${person.who} ${c.showId}`);
    must(c.effective === out[0].best.effectiveLater && c.channel === out[0].m.label, `${person.who} ${c.showId}: film page matches`, [c.effective, out[0].best.effectiveLater]);
  }
  for (const [i, [kind, match]] of ([["PVR or INOX", /PVR|INOX/i], ["Cinepolis", /Cin[eé]polis/i], ["any other hall", /^(?!.*(PVR|INOX|Cin[eé]polis))/i]] as const).entries()) {
    const c = chips.find((x) => x.showId === SHOWS[i]) ?? cheapest(match);
    if (!c) continue;
    const data = (await getShow(c.showId, wallet(person.cards)))!;
    const { out } = options(data.payload, person.cards, c.showId);
    const seat = data.payload.classes[0];
    console.log(`\n-- ${kind}: ${c.cinema}, ${timeIST(c.startsAt)}, ${c.format}, ${seat.name} ₹${seat.base} a seat  [${c.showId}]`);
    for (const o of out) {
      console.log(`   ${o.m.label}${o.m.confirmed ? "" : " (NOT confirmed to sell this cinema)"}: pay ₹${o.best.effectiveLater}, counter ₹${o.counter}, saved ₹${o.counter - o.best.effectiveLater}${o.m.priceIsEstimate ? " (price estimated)" : ""}`);
      for (const [i, step] of o.best.steps.entries()) console.log(`      ${i + 1}. ${step}`);
    }
    const needs = out.flatMap((o) => o.offers.filter((l) => l.works && l.confirmed && l.access === "needs").map((l) => `${l.who} on ${o.m.label} (₹${l.saves})`));
    const reported = out.flatMap((o) => o.offers.filter((l) => l.works && !l.confirmed).map((l) => `${l.who} on ${o.m.label} (₹${l.saves})`));
    if (reported.length) console.log(`   reported only, never counted: ${reported.slice(0, 3).join(", ")}${reported.length > 3 ? `, and ${reported.length - 3} more` : ""}`);
    if (needs.length) console.log(`   would also save with a card they lack: ${needs.slice(0, 3).join(", ")}${needs.length > 3 ? `, and ${needs.length - 3} more` : ""}`);
  }
}

console.log(fail ? `\n${fail} of ${checked} checks failed` : `\nall ${checked} budget scenario checks passed`);
process.exit(fail ? 1 : 0);
