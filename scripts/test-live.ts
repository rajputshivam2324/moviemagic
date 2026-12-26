// Pure parts of the live-fetch and data layer, plus the offer-reading rules.
// No network. Run: npm run -s test:live
import { readFileSync } from "node:fs";
import { districtSeatRef, districtSeats, districtStartsAt, parseCatalog, parseSeatMap } from "../ingest/district-direct";
import { gcFor, mediumsFor, chainOf, takesNoPvrCard } from "../lib/data/mediums";
import { bestRoute, priceOn } from "../lib/engine/market";
import type { FlowPayload } from "../lib/data/flow-types";
import { isConfirmed } from "../lib/engine/confirmed";
import { classifyOffer } from "../ingest/offer-rules";
import { backoffMs, summarise, TTL_MS, type StateRow } from "../lib/live/state";
import { inCity } from "../lib/live/district-city";
import { mergeCinemas, formatLabel } from "../lib/data/cinema-names";
import type { GCDeal } from "../lib/engine/solver";
import { seatClasses } from "../lib/data/seats";
import { cronAllowed } from "../lib/cron-auth";
import { bookableDays, dayKeyIST, weekdayIST } from "../lib/format";

let fail = 0;
const ok = (cond: boolean, name: string, detail: unknown = "") => {
  if (cond) return console.log(`  PASS ${name}`);
  fail++;
  console.error(`  FAIL ${name}`, detail);
};

const at = Date.parse("2026-12-23T09:00:00+05:30");
ok(districtStartsAt({ showTime: "2026-12-23T03:30" }) === at, "District showTime is UTC, not IST");
ok(districtStartsAt({ showTime: "2026-12-23T03:30", showTimeISO: "2026-12-23T09:00:00+05:30" }) === at, "District ISO time agrees");
ok(
  JSON.stringify(districtSeats({ sid: "1", cid: 1, mid: "a", showTime: "", areas: [{ label: "Gold", price: 200, sAvail: 0 }, { label: "Silver", price: 300, sAvail: 4 }] })) === '{"SILVER":300}',
  "a sold-out class is not a price",
);
ok(
  parseCatalog('"url":"https://www.district.in/movies/x-movie-tickets-in-pune-MV123456","name":"A \\u0026 B","image":"https://cdn.district.in/p.jpg"')[0]?.name === "A & B",
  "District film list with poster",
);

// ---- seat maps, from saved District answers ----
const sample = (name: string) => JSON.parse(readFileSync(`scripts/fixtures/district-seats-${name}.json`, "utf8"));
const mapOf = (name: string) => {
  const raw = sample(name);
  const r = parseSeatMap(raw, raw.cinemaInfo.sessions[0].sid, 1);
  if (r.state !== "ok") throw new Error(`${name}: ${r.reason}`);
  return r.map;
};
for (const [name, areas] of [["k2", "Prime Plus Rows 510, Prime Rows 420, Classic Rows 370"], ["k4", "Prime Rows 650, Classic Rows 620"]]) {
  const m = mapOf(name);
  const seats = m.areas.flatMap((a) => a.rows.flatMap((r) => r.seats));
  ok(m.areas.map((a) => `${a.name} ${a.price}`).join(", ") === areas, `${name}: classes are labelled and priced, back first`, m.areas.map((a) => `${a.name} ${a.price}`));
  ok(m.areas.every((a) => a.total === a.rows.flatMap((r) => r.seats).length && a.free === a.rows.flatMap((r) => r.seats).filter((s) => s.free).length), `${name}: free and total counts add up`);
  ok(m.cols === Math.max(...seats.map((s) => s.col)) && seats.every((s) => s.col >= 1), `${name}: seats sit on the grid`, m.cols);
  const taken = sample(name).seatLayout.colAreas.objArea.flatMap((a: { objRow: { objSeat: { SeatStatus: string }[] }[] }) => a.objRow.flatMap((r) => r.objSeat)).filter((s: { SeatStatus: string }) => s.SeatStatus !== "0").length;
  ok(seats.filter((s) => !s.free).length === taken, `${name}: only status "0" is free`);
}
const k4 = mapOf("k4");
// District's session summary said 97 free; its layout marks 92 seats free, and the layout is what we show
ok(k4.areas.reduce((t, a) => t + a.free, 0) === 92 && k4.areas.reduce((t, a) => t + a.total, 0) === 300, "k4: 92 of 300 free");
const reason = (raw: unknown) => {
  const r = parseSeatMap(raw, "1");
  return r.state === "ok" ? "ok" : r.reason;
};
ok(reason({ freeSeating: true }) === "free-seating" && reason({}) === "not-offered" && reason(null) === "not-offered", "no layout is said plainly");
const link = "https://www.district.in/seat-layout/Mm5dpqTqJz?encsessionid=1390-13277-obesmd-1390&type=MOVIES&contentid=176735&freeseating=false";
ok(
  JSON.stringify(districtSeatRef(link)) === '{"cinemaId":"1390","sessionId":"13277","movieCode":"OBESMD","contentId":"176735","formatCode":"Mm5dpqTqJz"}' &&
    !districtSeatRef(link.replace("www.district.in", "evil.example")) && districtSeatRef(link.replace("Mm5dpqTqJz", "iG~ehOBE63"))?.formatCode === "iG~ehOBE63" && !districtSeatRef("junk") && !districtSeatRef(null),
  "seat ids come only from a stored District link",
);

// ---- where a cinema can be booked, and which gift cards spend there ----
const card = (brand: string, redeemOn: string, stackingNote = "", confidence = 80): GCDeal => ({
  id: `V|${brand}`, vendor: "V", brand, redeemOn, stackingNote, confidence, discountPct: 20, denominations: null,
  customAmount: true, usageType: "ONE_TIME", maxPerTxn: null, paymentModes: null, deepLink: null,
});
const cards = [card("PVR", "PVR_DIRECT"), card("BMS", "BMS"), card("CINEPOLIS", "CHAIN_SITE", "seller says: Redeem Online"), card("MOVIETIME", "CHAIN_SITE")];
const usable = (chain: string, name: string) => gcFor(chainOf(chain, name), mediumsFor({ chain, name }, 30, cards), cards).map((c) => c.brand).join();
ok(usable("PVR_INOX", "PVR Saket") === "PVR,BMS" && usable("OTHER", "INOX Nehru Place") === "PVR,BMS", "PVR and INOX take the PVR card");
ok(usable("CINEPOLIS", "Cinepolis Saket") === "BMS,CINEPOLIS" && usable("OTHER", "Cinépolis DLF") === "BMS,CINEPOLIS", "Cinepolis takes its own card, even filed as OTHER");
ok(usable("OTHER", "Movietime Cubic Mall") === "BMS,MOVIETIME", "a MovieTime card never applies at Cinepolis, or the other way round");
ok(usable("OTHER", "Delite Cinema") === "BMS", "an independent hall takes no chain's card");
ok(gcFor("PVR_INOX", mediumsFor({ chain: "PVR_INOX", name: "PVR" }), [card("PVR", "PVR_DIRECT", "", 40)]).length === 0, "an unverified card is left out");
const sells = (chain: string, name: string, gc: GCDeal[] = []) => mediumsFor({ chain, name }, 30, gc).map((m) => `${m.id}${m.confirmed ? "" : "?"}`).join();
ok(sells("PVR_INOX", "PVR Saket") === "DISTRICT,PVR_DIRECT,PVR_COUNTER?,BMS?", "PVR cinema: District, PVR, its counter as an extra, BookMyShow unconfirmed");

// ---- checkout facts read on 25 Dec 2026 ----
const flow = (chain: string, name: string, deals: GCDeal[], city = ""): FlowPayload => {
  const mediums = mediumsFor({ chain, name, city }, 30, deals);
  return { classes: [], mediums, offers: [], gcDeals: gcFor(chain, mediums, deals).map((d) => ({ ...d, url: null })), profile: { cards: [], memberships: [] }, weekday: 5, gstPct: 18 };
};
const two = (base: number) => [{ name: "x", base, qty: 2 }];
const cinepolis = flow("CINEPOLIS", "Cinepolis Saket", [{ ...card("CINEPOLIS", "CHAIN_SITE", "seller says: Redeem Online"), maxPerTxn: 1, maxAmount: 500 }]);
const site = priceOn(cinepolis, "CHAIN_SITE", two(320));
ok(site.counter === 709, "Cinepolis' own site: ₹69 all in for two, so 2 x ₹320 = ₹709");
ok(site.best.gc!.face === 500 && site.best.gc!.cards === null && site.best.payAtCheckout === 209, "Cinepolis takes one gift card a booking, even when one is too small");
const pvrCard = card("PVR", "PVR_DIRECT", "seller says: Redeem Online and In-store");
const usual = flow("PVR_INOX", "PVR Saket", [pvrCard]);
const counter = priceOn(usual, "PVR_COUNTER", two(180));
ok(counter.counter === 360 && counter.best.outNow === 288 && counter.best.steps.some((x) => x.includes("ask for the total")), "PVR counter: the card pays for the seats, no fee assumed", counter.best.outNow);
ok(bestRoute(usual, two(180)).medium.id !== "PVR_COUNTER", "the cheaper counter is never the headline");
ok(priceOn(flow("PVR_INOX", "PVR Saket", [card("PVR", "PVR_DIRECT", "Redeem Online")]), "PVR_DIRECT", two(180)).best.gc !== null, "an online-only card still works online");
ok(!flow("PVR_INOX", "PVR Saket", [card("PVR", "PVR_DIRECT", "Redeem Online")]).gcDeals.some((d) => d.redeemOn === "PVR_COUNTER"), "but not at the counter");
const opulent = flow("PVR_INOX", "PVR Opulent, The Opulent Mall, Ghaziabad", [pvrCard], "delhi-ncr");
ok(opulent.gcDeals.length === 0 && !opulent.mediums.some((m) => m.counter) && !!opulent.mediums.find((m) => m.id === "PVR_DIRECT")?.note?.includes("not accepted"), "no PVR card at an excluded cinema, and the page says why");
ok(takesNoPvrCard("INOX Hind, Kolkata") && takesNoPvrCard("INOX City Centre", "siliguri") && !takesNoPvrCard("INOX City Centre, Salt Lake", "kolkata") && !takesNoPvrCard("Cinepolis Opulent Ghaziabad"), "excluded by mall and city together");
ok(sells("CINEPOLIS", "Cinepolis Saket", cards) === "DISTRICT,BMS?,CHAIN_SITE" && sells("CINEPOLIS", "Cinepolis Saket") === "DISTRICT,BMS?,CHAIN_SITE?", "a chain site is proven only by the card seller's words");
ok(sells("OTHER", "Movietime Cubic Mall", cards) === "DISTRICT,BMS?,CHAIN_SITE?" && sells("CARNIVAL", "Miraj") === "DISTRICT,BMS?", "nothing is assumed for the rest");

const row = (o: Partial<StateRow>): StateRow => ({ key: "k", lockedUntil: 0, owner: null, showsAt: null, okAt: null, failedAt: null, failures: 0, lastError: null, ...o });
const now = 1_000_000_000;
ok(summarise([undefined], now).state === "loading", "nothing cached = loading");
ok(summarise([row({ lockedUntil: now + 1 })], now).state === "loading", "first fetch running = loading");
ok(summarise([row({ lockedUntil: now + 1, showsAt: now - 1 })], now).state === "refreshing", "some data while running = refreshing");
ok(summarise([row({ okAt: now - TTL_MS + 1 })], now).state === "fresh", "under 20 minutes = fresh");
ok(summarise([row({ okAt: now - TTL_MS - 1 })], now).state === "refreshing", "older = refreshing");
ok(summarise([row({ okAt: now - 5 }), row({ failedAt: now - 1, okAt: now - TTL_MS * 2 })], now).state === "failed", "one source failing = failed");
ok(summarise([row({ okAt: now - 5 }), undefined], now).state === "refreshing", "a source never fetched is not fresh");
ok(backoffMs(1) === 120_000 && backoffMs(9) === 1_800_000, "back-off grows and is capped");

const merged = mergeCinemas([
  { id: "a", name: "King's PVR Vikaspuri Delhi" }, { id: "b", name: "PVR Vikaspuri, New Delhi" },
  { id: "c", name: "PVR Pacific Subhash Nagar Delhi" }, { id: "d", name: "PVR Pacific D21 Dwarka" },
]);
ok(merged.get("a") === merged.get("b"), "same cinema from two sellers merges");
ok(merged.get("c") !== merged.get("d"), "different cinemas stay apart");
const same = (a: string, b: string, ...others: string[]) => {
  const m = mergeCinemas([a, b, ...others].map((name) => ({ id: name, name })));
  return m.get(a) === m.get(b);
};
ok(same("PVR Sangam Delhi", "PVR Sangam, R.K. Puram, New Delhi"), "an added locality merges");
ok(same("INOX Sapphire 83 Gurugram", "INOX Gurugram Sapphire 83,  Sapphire Mall, Gurugram"), "a repeated city and mall merge");
ok(same("PVR Pebble Downtown Sec-12, Faridabad", "PVR Pebble Downtown, Sector 12, Faridabad"), "Sec and Sector agree");
ok(same("PVR: Citi Mall, Andheri (W) Mumbai", "PVR Citi Mall, Andheri (West), Mumbai"), "(W) and (West) agree");
ok(!same("PVR Pacific D21 Dwarka", "PVR Pacific, Rohini, New Delhi", "PVR Pacific Subhash Nagar Delhi"), "a short name shared by several buildings merges with none");
ok(!same("INOX Insignia At RCube Monad Mall Delhi", "INOX RCube Monad Mall, New Delhi"), "a premium wing stays apart");
ok(!same("PVR Phoenix Mumbai", "PVR Phoenix, Lower Parel, Pune"), "other cities stay apart");
ok(!same("METRO INOX Cinemas,Marine Lines Mumbai", "Metro INOX Cinema, M.G. Road, Mumbai"), "a different locality is not guessed");
ok(formatLabel("2D") === "2D", "format spellings");

ok(seatClasses({ GOLD: 200 }, null, null, null).length === 0, "an unpriced listing has no seats");
ok(seatClasses(null, 200, 0, { seats: { "CLASSIC ROWS": { price: 200, fee: 30 }, RECLINER: { price: 500, fee: 60 } } })[0].name === "Classic Rows", "each class keeps its own fee");

const from = (sourceUrl: string, validTill: number | null = null) => isConfirmed({ sourceUrl, validTill }, now);
ok(from("https://www.icici.bank.in/x") && from("https://in.bookmyshow.com/offers/y") && from("https://www.visa.co.in/z") && from("https://www.pvrcinemas.com/offers"), "the bank's or platform's own page confirms an offer");
ok(!["https://www.grabon.in/a", "https://kaunsacard.com/b", "https://www.livemint.com/c", "https://icici.bank.in.example.com/d", "https://notpvrcinemas.com/e", "junk"].some((u) => from(u)), "coupon sites, news and look-alikes do not");
ok(!from("https://www.pvrcinemas.com/offers", now - 1), "nor does anything expired");

ok(!cronAllowed(null, "s") && !cronAllowed("Bearer s", undefined) && !cronAllowed("Bearer ", "") && !cronAllowed("Bearer x", "s") && cronAllowed("Bearer s", "s"), "cron bearer check");

ok(dayKeyIST(Date.parse("2026-12-22T20:00:00Z")) === "2026-12-23" && weekdayIST(Date.parse("2026-12-22T20:00:00Z")) === 3, "IST day and weekday");
ok(bookableDays(now).length === 7, "seven bookable days");

const city = { slug: "jaipur", lat: 26.91, lng: 75.79 };
ok(inCity({ cinemaInfo: { name: "x", latitude: 26.85, longitude: 75.8 } }, city) && !inCity({ cinemaInfo: { name: "x", latitude: 28.6, longitude: 77.2 } }, city), "cinemas are kept by distance");

// offer reading: the rows that used to be given to everybody
const c = (title: string, tnc = "", bank = "") => classifyOffer({ title, tnc, bank });
const jupiter = c("Jupiter App UPI Offer | Flat Rs.100 Cashback", "Offer valid only for users who download Jupiter app and complete their first successful transaction");
ok(jupiter.stackGroup === "WALLET" && jupiter.provider === "JUPITER_UPI" && jupiter.status === "NEW_USER", "Jupiter: app + new users only", jupiter);
ok(c("Get Upto 100 Cashback on Cred UPI", "Use Cred UPI to complete your transaction").status === "VARIABLE", "'up to' cashback has no known value");
ok(c("Flat Rs.25 Cashback", "Cashback can be claimed through scratch card on the MobiKwik app").status === "VARIABLE", "scratch cards have no known value");
ok(c("New User UPI Offer | Flat Rs.75 Cashback", "MobiKwik UPI").status === "NEW_USER", "new users only");
const mk = c("Flat Rs.100 Cashback on MobiKwik UPI", "Offer valid for all users. Minimum transaction value: Rs. 300.");
ok(mk.status === "ACTIVE" && mk.stackGroup === "WALLET" && mk.mov === 300, "flat app cashback keeps its minimum", mk);
const fk = c("Axis Flipkart Credit Card 4 % CB on Transaction", "Maximum Cash Back INR 100");
ok(fk.stackGroup === "BANK" && fk.provider === "Axis|Flipkart" && fk.kind === "CASHBACK_PCT" && fk.cap === 100, "co-branded card", fk);
ok(c("50%off up to Rs250 with Axis Delight Debit Card", "Discounted amount cannot exceed INR 250/-", "Axis").provider === "Axis|Delight", "named card only");
ok(c("ICICI Bank - Debit Card 25% Off on Movie Ticket", "Maximum discount is up to INR 100", "ICICI").provider === "ICICI|*", "any card of the bank");
ok(c("Flat Rs 200 off on movies", "Terms apply").status === "UNPARSED", "no card, app or code: not applied");

console.log(fail ? `\n${fail} failed` : "\nall live/data assertions passed");
if (fail) process.exit(1);
