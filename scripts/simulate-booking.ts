// End-to-end booking simulation — the exact path the future UI takes:
//   movie → REAL shows from the DB (per channel) → legal stacks ranked by effective price → deep link
// Offers + GC deals + shows all come live from the database.
//   npx tsx scripts/simulate-booking.ts [movieTitle] [--cards "ICICI|Rubyx,SBI|Elite"] [--memberships TIMES_PRIME] [--spend-met] [--tickets 2]
import { db, schema } from "../db/client";
import { gcIsFresh } from "../lib/engine/fresh";
import { offerFromRow, gcFromRow, solve, type ShowContext, type Profile, type SeatLine } from "../lib/engine/solver";

const args = process.argv.slice(2);
const flagVal = (flag: string): string | undefined => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
const movieArg = args.find((a) => !a.startsWith("--"));

// ---- load everything live from the database ----
const allShows = await db.select().from(schema.shows);
const listings = await db.select().from(schema.channelListings);
const cinemas = new Map((await db.select().from(schema.cinemas)).map((c) => [c.id, c]));
const movies = await db.select().from(schema.movies);
// match by title across channel-specific rows (PVR keys "ramayana-hindi", District keys "ramayana")
const matchedIds = movies.filter((m) => movieArg ? m.title.toLowerCase().includes(movieArg.toLowerCase()) : true).map((m) => m.id);
const movie = movies.find((m) => matchedIds.includes(m.id));
if (!movie) { console.error("no movies in DB — run npm run ingest first"); process.exit(1); }

const offers = (await db.select().from(schema.offers)).map(offerFromRow);
const gcDeals = (await db.select().from(schema.gcDeals)).filter((r) => gcIsFresh(r.fetchedAt)).map(gcFromRow);

const profile: Profile = {
  cards: (flagVal("--cards") ?? "ICICI|Rubyx").split(",").map((s) => s.trim()),
  memberships: (flagVal("--memberships") ?? "TIMES_PRIME").split(",").map((s) => s.trim()).filter(Boolean),
  wallets: ["AMAZON_PAY", "PAYTM_UPI"],
  spendGateMet: args.includes("--spend-met"), // honest default: false
};

const nTickets = Number(flagVal("--tickets") ?? 2);

// ---- pick real upcoming shows for this movie, across channels ----
const nowMs = Date.now();
const horizon = nowMs + 48 * 3600_000; // next 48h
const movieShows = allShows
  .filter((s) => matchedIds.includes(s.movieId) && s.startsAt > nowMs && s.startsAt < horizon)
  .sort((a, b) => a.startsAt - b.startsAt);
// one show per (cinema, channel) to spread coverage
const seen = new Set<string>();
const picked: { show: (typeof movieShows)[number]; listing: (typeof listings)[number] }[] = [];
for (const s of movieShows) {
  const listing = listings.find((l) => l.showId === s.id);
  if (!listing) continue;
  const cinema = cinemas.get(s.cinemaId);
  const dedupeKey = `${cinema?.id}|${listing.channel}`;
  if (seen.has(dedupeKey)) continue;
  seen.add(dedupeKey);
  picked.push({ show: s, listing });
  if (picked.length >= 10) break;
}

console.log(`Movie: ${movie.title} (${movie.language ?? "?"}) — ${movieShows.length} live shows in 48h, offers: ${offers.length}, GC deals: ${gcDeals.length}`);
console.log(`Profile: cards=${profile.cards.join("/")} memberships=${profile.memberships.join("/")} spendGateMet=${!!profile.spendGateMet}\n`);

if (!picked.length) {
  console.log("no upcoming shows for this movie in 48h — try another title:");
  const withShows = movies.filter((m) => allShows.some((s) => s.movieId === m.id));
  console.log("  " + withShows.map((m) => m.title).join(" · "));
  process.exit(0);
}

const allStacks: { show: (typeof picked)[number]["show"]; listing: (typeof listings)[number]; cinemaName: string; stack: ReturnType<typeof solve>[number] }[] = [];
for (const { show, listing: listingForShow } of picked) {
  const cinema = cinemas.get(show.cinemaId);
  const listing = listingForShow;
  const classes = show.seatClasses ?? {};
  const klass = Object.keys(classes)[0] ?? "CLASSIC";
  const base = classes[klass] ?? listing.basePerTicket ?? 0;
  const ctx: ShowContext = {
    channel: listing.channel,
    lines: [{ klass, qty: nTickets, base, fee: listing.feePerTicket ?? 0 } as SeatLine],
    gstPct: 18,
    processingFee: 20,
    dayOfWeek: new Date(show.startsAt).getDay(),
  };
  for (const s of solve(ctx, offers, gcDeals, profile).slice(0, 2)) {
    allStacks.push({ show, listing, cinemaName: cinema?.name ?? show.cinemaId, stack: s });
  }
}

allStacks.sort((a, b) => a.stack.effectiveLater - b.stack.effectiveLater);

console.log(`Booking ${nTickets} tickets — top legal stacks on REAL shows (next 48h):\n`);
for (const { show, listing, cinemaName, stack } of allStacks.slice(0, 8)) {
  const t = new Date(show.startsAt);
  console.log(`₹${stack.effectiveLater} effective (${stack.savingsPct}% off ₹${stack.gross}) — ${cinemaName} ${show.format} ${t.toLocaleString("en-IN", { weekday: "short", hour: "numeric", minute: "2-digit" })} via ${listing.channel}`);
  for (const st of stack.steps) console.log(`   → ${st}`);
  for (const w of stack.warnings.slice(0, 3)) console.log(`   ! ${w}`);
  console.log(`   ↗ ${listing.deepLink}\n`);
}

// data-truth ledger — what this simulation still cannot know
console.log("DATA GAPS this run exposed:");
console.log("  · PVR_DIRECT + DISTRICT + BMS: real shows, real per-class prices, deep links (live)");
console.log("  · DISTRICT + BMS convenience fee is a ₹30 estimate — District fee API needs login; BMS fee from seatlayout verify pending");
console.log("  · BMS offers are marketing-text parsed (confidence 80) — YES/Bandhan BOGO per-card caps unverified; 1 UNPARSED quarantined");
console.log("  · GC rows stale (fetched Nov 12): WOOHOO|*, AMAZON|*, CRED|*, GYFTR|PVR — unscrapable via plain HTTP; Zingoy 403 today");
console.log("  · spend-gates were " + (profile.spendGateMet ? "marked met (unverified)" : "NOT met → card BOGOs excluded"));
console.log("  · max-uses-per-month not tracked per user yet (profile.usesThisMonth)");
