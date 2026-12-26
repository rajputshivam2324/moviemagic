// Fetching, seat maps, outbound links and pages end to end with a fake District,
// in a database made for the run and dropped after it. No request leaves the
// machine. Never point it at anything you care about.
// Run: TEST_DATABASE_URL=postgres://user@127.0.0.1:5432/postgres npm run -s test:refresh
import pg from "pg";

const server = process.env.TEST_DATABASE_URL;
if (!server || /neon\.tech/i.test(server)) {
  console.error("set TEST_DATABASE_URL to a throwaway Postgres server (not Neon): the test creates a database there");
  process.exit(2);
}
const name = `mm_test_${process.pid}_${Date.now()}`;
const admin = new pg.Client({ connectionString: server });
await admin.connect();
await admin.query(`CREATE DATABASE ${name}`);
const testUrl = new URL(server);
testUrl.pathname = `/${name}`;
process.env.DATABASE_URL = testUrl.href;
process.env.COLLECTOR_URL = "https://collector.test";
delete process.env.LIVE_FETCH;

const { db, schema } = await import("../db/client");
const { migrate } = await import("drizzle-orm/node-postgres/migrator");
await migrate(db, { migrationsFolder: "db/migrations" });
await (await import("../db/seed-offers")).seed(); // real offers and gift cards, into this database only
const { dayIST, dayStartIST } = await import("../lib/format");
const day = dayIST(1);

// ---- the fake District (and PVR's offer list) ----
let calls: string[] = [];
let posted: Record<string, unknown>[] = [];
let mode: "ok" | "down" | "refuse" = "ok";
let dropLateShow = false;
let asCollector = "";
delete process.env.CRON_SECRET;
const json = (body: unknown) => new Response(JSON.stringify(body));
globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
  const u = new URL(String(url));
  if (u.host === "api3.pvrcinemas.com" && u.pathname.endsWith("/offer/list")) {
    calls.push("pvr-offers");
    return json({ result: "success", output: {} });
  }
  if (u.host === "www.zingoy.com") {
    calls.push("zingoy");
    return new Response("Forbidden", { status: 403 });
  }
  if (u.pathname.startsWith("/seats/")) {
    calls.push("collector");
    asCollector = new Headers(init?.headers).get("authorization") ?? "";
    if (mode === "down") return new Response("down", { status: 500 });
    return json({ state: "ok", map: { checkedAt: Date.now(), cols: 2, areas: [] } });
  }
  if (u.host !== "www.district.in") throw new Error(`test tried to reach ${u.host}`);
  const path = u.pathname.split("/").pop()!;
  calls.push(path);
  if (mode === "refuse") return new Response("Access Denied", { status: 403 });
  if (mode === "down" && (path === "sessions" || path === "select-seat")) return new Response("down", { status: 500 });
  if (path === "testville-movie-tickets")
    return new Response('"url":"https://www.district.in/movies/test-film-movie-tickets-in-testville-MV123456","name":"Test Film","image":"https://cdn.district.in/p.jpg"');
  if (path === "details") return json({ data: { language_format: [{ language: "Hindi", format: "fmtHi" }, { language: "English", format: "fmtEn" }] } });
  if (path === "sessions") {
    const date = u.searchParams.get("date")!;
    const english = u.searchParams.get("movieCode") === "fmtEn";
    const session = (cid: number, sid: string, time: string, sAvail = 9) => ({
      sid, cid, mid: "MVX", showTime: "", showTimeISO: `${date}T${time}:00+05:30`, scrnFmt: english ? "3D" : "2D",
      areas: [{ label: "Gold", price: 250, sAvail }, { label: "Recliner", price: 600, sAvail }],
    });
    const cinema = (cid: number, name: string, chainKey: string) => ({
      cinemaInfo: { name, chainKey, city: "Testville", latitude: 10, longitude: 10 },
      sessions: [
        english ? session(cid, `${cid}2`, "19:00") : session(cid, `${cid}1`, "10:00"),
        ...(english || cid !== 7 ? [] : [session(cid, "73", "22:00", 0)]), // sold out: listed, no price
      ].filter((s) => !(dropLateShow && cid === 7 && s.sid === "72")),
    });
    return json({ pageData: { nearbyCinemas: [cinema(7, "PVR Test Mall, Testville", "PVR")], farCinemas: [cinema(8, "Cinepolis Test Mall, Testville", "CINEPOLIS")] } });
  }
  if (path === "select-seat") {
    const body = JSON.parse(String(init?.body));
    posted.push(body);
    await new Promise((r) => setTimeout(r, 50));
    const seat = (GridSeatNum: number, SeatStatus: string) => ({ GridSeatNum, SeatStatus, displaySeatNumber: String(GridSeatNum) });
    return json({
      freeSeating: false,
      seatLayout: { colAreas: { objArea: [{ AreaCode: "G", AreaPrice: 250, objRow: [{ PhyRowId: "B", objSeat: [seat(1, "0"), seat(2, "1"), seat(4, "0")] }, { PhyRowId: "", objSeat: [] }] }] } },
      cinemaInfo: { sessions: [{ sid: body.sessionId, areas: [{ code: "G", label: "GOLD", price: 250 }] }] },
    });
  }
  return new Response("not found", { status: 404 });
}) as typeof fetch;

const { refreshNow, ensureFresh, freshness } = await import("../lib/live/refresh");
const { blockSource, blockedSources, cooldownMs, claim, release } = await import("../lib/live/state");
const { saveShows } = await import("../ingest/persist");
const { loadOffers } = await import("../lib/data/load");
const { forget } = await import("../lib/live/context");
const { takeRequest, SEATS_PER_HOUR, HOURLY_BUDGET } = await import("../ingest/budget");
const { cityListings, showListing } = await import("../lib/data/shows");
const { and, eq, like } = await import("drizzle-orm");
const { deleteEndedShows } = await import("../ingest/persist");
const { GET: seatRoute } = await import("../app/api/seats/[showId]/route");
const { deleteOldSeatMaps } = await import("../lib/live/seats");

let fail = 0;
const ok = (cond: boolean, name: string, detail: unknown = "") => {
  if (cond) return console.log(`  PASS ${name}`);
  fail++;
  console.error(`  FAIL ${name}`, detail);
};
const count = (path: string) => calls.filter((c) => c === path).length;
const reset = () => ((calls = []), (posted = []));
const clearState = async () => {
  await db.delete(schema.fetchState);
  await db.delete(schema.requestBudget);
};
const spend = (name: string, used: number) => {
  const key = `${name}:${Math.floor(Date.now() / 3_600_000)}`;
  return db.insert(schema.requestBudget).values({ key, used }).onConflictDoUpdate({ target: schema.requestBudget.key, set: { used } });
};

await clearState();
await db.insert(schema.cities).values({ slug: "testville", name: "Testville", lat: 10, lng: 10, districtKey: "testville", updatedAt: Date.now() });

let r = await refreshNow("testville", day);
let shows = await cityListings("testville");
ok(!!r?.ok && shows.length === 4, "fetches the bookable shows of both cinemas", [r?.error, shows.length]);
ok((await cityListings("testville", undefined, true)).length === 5, "a sold-out show is kept, without a price");
ok(shows.every((s) => (s.format === "3D") === s.movieId.endsWith("english")), "each show keeps its own language variant");
ok(shows.every((s) => s.classes[0].base === 250 && s.classes[0].fee === 30), "prices and estimated fee stored");

reset();
ok((await refreshNow("testville", day)) === null && calls.length === 0, "a second call asks nothing");

dropLateShow = true;
r = await refreshNow("testville", day, { force: true });
ok((await cityListings("testville")).length === 3, "a vanished show is removed", r);

mode = "down";
r = await refreshNow("testville", day, { force: true });
ok(!r!.ok && (await cityListings("testville")).length === 3, "a failed fetch keeps the old shows", r);
ok((await freshness("testville", [day])).state === "failed", "and says so");
mode = "ok";
dropLateShow = false;

// LIVE_FETCH=off: the database only
await clearState();
await db.insert(schema.fetchState).values({ key: `district:testville:${day}`, okAt: Date.now() - 9 * 3_600_000 });
process.env.LIVE_FETCH = "off";
reset();
const f = await ensureFresh("testville", day);
ok(calls.length === 0 && f.state === "old" && f.checkedAt != null, "off: old data is served with its age, nothing asked", f);
await db.update(schema.fetchState).set({ okAt: Date.now() });
ok((await ensureFresh("testville", day)).state === "fresh", "off: recent data is fresh");
ok((await ensureFresh("testville", dayIST(3))).state === "old" && calls.length === 0, "off: nothing cached is not 'loading'");
delete process.env.LIVE_FETCH;

// hourly budget
await clearState();
await spend("district", HOURLY_BUDGET.district);
reset();
ok((await refreshNow("testville", dayIST(3))) === null && (await ensureFresh("testville", dayIST(3))).state === "failed" && calls.length === 0, "budget spent: nothing asked, no endless 'loading'");
await clearState();
await spend("district", HOURLY_BUDGET.district - 1); // the film list and languages are remembered
reset();
r = await refreshNow("testville", day);
ok(!!r?.stoppedForBudget && r.ok && calls.length === 1, "stops at the budget without calling it a failure", [r, calls]);
await clearState();
r = await refreshNow("testville", day);
ok(!!r?.ok && !r.stoppedForBudget && (await cityListings("testville")).length === 4, "the next run finishes the job", r);

// ---- seat maps ----
const listed = await cityListings("testville");
const show = listed.find((s) => s.chain === "PVR_INOX" && s.format === "2D")!;
const other = listed.find((s) => s.chain === "CINEPOLIS")!;
const seats = async (id: string, query = "") => {
  const res = await seatRoute(new Request(`http://x/api/seats/${id}${query}`), { params: Promise.resolve({ showId: id }) });
  return { status: res.status, cache: res.headers.get("cache-control"), cdn: res.headers.get("vercel-cdn-cache-control"), body: await res.json() };
};
await clearState();
reset();
let s = await seats(show.showId, "?cinemaId=999&sessionId=999");
ok(s.status === 200 && s.cache === "no-store" && s.body.state === "ok", "seat map is served, not cached by the browser", s);
ok(s.body.map.areas[0].name === "Gold" && s.body.map.areas[0].free === 2 && s.body.map.areas[0].total === 3 && s.body.map.cols === 4 && s.body.map.areas[0].rows.length === 1, "classes, free seats and grid columns", s.body.map);
ok(posted[0].cinemaId === 7 && posted[0].sessionId === "71" && posted[0].moviecode === "MVX" && posted[0].contentId === 123456 && posted[0].cityKey === "testville" && posted[0].sessionDate === day, "upstream ids come from our database, never from the visitor", posted[0]);
reset();
s = await seats(show.showId);
ok(s.body.state === "ok" && calls.length === 0, "a second visitor within a minute costs no request");
await db.delete(schema.seatMaps);
reset();
await Promise.all([1, 2, 3, 4, 5].map(() => seats(show.showId)));
ok(count("select-seat") === 1, "simultaneous visitors share one request", calls);
await db.update(schema.seatMaps).set({ expiresAt: 0 });
reset();
await seats(show.showId);
ok(count("select-seat") === 1, "an old map is fetched again", calls);

await db.delete(schema.seatMaps);
await clearState();
await spend("seats", SEATS_PER_HOUR);
reset();
s = await seats(show.showId);
ok(SEATS_PER_HOUR === HOURLY_BUDGET.district / 2 && s.body.reason === "busy" && calls.length === 0, "seat maps stop at half of the hour's budget", s.body);
await takeRequest("district"); // throws if listings were starved
ok(true, "and listings can still be fetched");

await clearState();
mode = "down";
reset();
s = await seats(show.showId);
ok(s.body.state === "unavailable" && s.body.reason === "busy", "a failed read is 'busy'", s.body);
const tried = calls.length;
await seats(show.showId);
ok(calls.length === tried, "and is not repeated straight away", calls);
mode = "ok";

reset();
ok((await seats("nope")).status === 404 && (await seats("../etc/passwd")).status === 404, "an unknown show is a 404");
const past = Date.now() - 60_000;
await db.insert(schema.shows).values({ id: "begun", movieId: "test-film-hindi", cinemaId: show.cinemaId, startsAt: past, format: "2D", updatedAt: past });
ok((await seats("begun")).body.reason === "started", "a started show has no seat map");
const soon = Date.now() + 86_400_000;
await db.insert(schema.shows).values({ id: "pvr-only", movieId: "test-film-hindi", cinemaId: show.cinemaId, startsAt: soon, format: "2D", updatedAt: soon });
await db.insert(schema.channelListings).values({ showId: "pvr-only", channel: "PVR_DIRECT", basePerTicket: 250, deepLink: "https://www.pvrcinemas.com/x", scrapedAt: Date.now() });
ok((await seats("pvr-only")).body.reason === "not-offered" && calls.length === 0, "none of these asked District");
ok((await showListing("pvr-only")) === null && (await cityListings("testville", undefined, true)).every((x) => x.showId !== "pvr-only"), "a show only PVR listed is no longer read");

process.env.LIVE_FETCH = "off";
await db.delete(schema.seatMaps);
ok((await seats(show.showId)).body.reason === "no-copy", "off and nothing cached: no copy, and no promise that waiting helps");
delete process.env.LIVE_FETCH;
await seats(show.showId);
await db.update(schema.seatMaps).set({ expiresAt: Date.now() - 1000 });
process.env.LIVE_FETCH = "off";
reset();
ok((await seats(show.showId)).body.state === "ok" && calls.length === 0, "off: the cached map is served, nothing asked");

// ---- the film page and the show page agree ----
const { getShow, getFilm, getHome } = await import("../lib/data/site");
const { headlineOn, priceOn } = await import("../lib/engine/market");
const wallet = { cards: [] as string[], memberships: [], wallets: ["AMAZON_PAY", "PAYTM_UPI"], spendGateMet: false, uses: { month: "", counts: {} } };
const wrong: unknown[] = [];
let compared = 0;
for (const cards of [[], ["ICICI|Rubyx"], ["HDFC|Regalia"]]) {
  for (const qty of [1, 2, 5]) {
    const film = await getFilm("test-film", { qty, city: "testville", day }, { ...wallet, cards });
    for (const cinema of film!.cinemas)
      for (const chip of cinema.shows.filter((c) => c.effective !== null)) {
        const data = (await getShow(chip.showId, { ...wallet, cards }))!;
        const lines = [{ ...data.payload.classes[0], qty }];
        const head = headlineOn(data.payload, lines);
        const confirmed = data.payload.mediums.filter((m) => m.confirmed).map((m) => priceOn(data.payload, m.id, lines).best.effectiveLater);
        compared++;
        if (head.effective !== chip.effective || head.counter !== chip.counter || head.medium.label !== chip.channel || head.effective !== Math.min(...confirmed))
          wrong.push({ cards, qty, chip, head: [head.effective, head.counter, head.medium.label], confirmed });
      }
  }
}
ok(compared >= 36 && !wrong.length, `film page price = show page default = best confirmed medium (${compared} compared)`, wrong.slice(0, 2));
const payload = (await getShow(other.showId, wallet))!.payload;
ok(payload.mediums.map((m) => m.id).join() === "DISTRICT,BMS,CHAIN_SITE" && payload.gcDeals.every((d) => d.brand === "CINEPOLIS" || d.brand === "BMS"), "a Cinepolis show is offered only its own and BookMyShow's cards", payload.gcDeals.map((d) => d.id));
const home = await getHome(wallet, "testville");
ok(home.deals.every((d) => d.channel !== "BookMyShow"), "BookMyShow never makes a headline claim");

// a show nobody has priced can still be opened, but is never listed as a price
const bare = await getShow((await cityListings("testville", undefined, true)).find((x) => !x.classes.length)!.showId, wallet);
ok(!!bare && !bare.payload.classes.length, "getShow returns a sold-out show with no prices", bare?.payload);
const film = await getFilm("test-film", { qty: 2, city: "testville", day }, wallet);
const chips = film!.cinemas.flatMap((c) => c.shows);
ok(chips.some((c) => c.counter === null && c.effective === null), "the film page lists it without a price");
ok((await getShow("no-such-show", wallet)) === null, "getShow is null only for a show that does not exist");
delete process.env.LIVE_FETCH;

// ---- PVR: its offer list, once a day, and nothing else ----
const { runJob } = await import("../lib/live/jobs");
await clearState();
await db.delete(schema.jobRuns);
reset();
await runJob("offers");
ok(count("pvr-offers") === 1, "the offers job asks PVR for its offer list", calls);
reset();
const second = await runJob("offers");
ok(count("pvr-offers") === 0 && second.summary.includes("already asked today"), "and only once a day", [calls, second.summary]);
await clearState();
await blockSource("pvr", "HTTP 403");
reset();
await runJob("offers");
ok(count("pvr-offers") === 0, "never while PVR is refusing us", calls);

// ---- a gift card seller that refuses is left until tomorrow ----
const { refreshGcDeals } = await import("../ingest/gc-deals");
await clearState();
reset();
await refreshGcDeals();
await refreshGcDeals();
ok(count("zingoy") === 1, "a 403 from a gift card seller is not asked again today", calls);
const [held] = await db.select().from(schema.fetchState).where(eq(schema.fetchState.key, "gc:www.zingoy.com:blocked"));
ok(!!held && held.lockedUntil === dayStartIST(dayIST(1)), "it is asked again from tomorrow", held);

// ---- refusal ----
await clearState();
await db.delete(schema.seatMaps);
mode = "refuse";
reset();
r = await refreshNow("testville", day);
const sent = calls.length;
ok(!r!.ok && sent === 1 && (await blockedSources()).has("district"), "a 403 is not retried", calls);
reset();
await refreshNow("testville", day, { force: true });
ok(calls.length === 0 && (await seats(show.showId)).body.reason === "busy" && calls.length === 0, "and nothing asks again, listings or seats", calls);
ok((await freshness("testville", [day])).state === "failed", "state is 'failed'");

const block = async () => (await db.select().from(schema.fetchState).where(eq(schema.fetchState.key, "district:blocked")))[0];
const minutes: number[] = [Math.round(((await block()).lockedUntil - Date.now()) / 60_000)];
for (let i = 0; i < 3; i++) {
  await db.update(schema.fetchState).set({ lockedUntil: 0 }).where(like(schema.fetchState.key, "district:blocked"));
  await blockSource("district", "HTTP 403");
  minutes.push(Math.round(((await block()).lockedUntil - Date.now()) / 60_000));
}
ok(minutes.join() === "30,120,720,720" && cooldownMs(1) === 1_800_000, "cooldown 30 min, 2 h, then 12 h", minutes);
mode = "ok";

// ---- clean-up ----
const ago = Date.now() - 4 * 86_400_000;
for (const id of ["old-plain", "old-clicked"]) {
  await db.insert(schema.shows).values({ id, movieId: "m", cinemaId: "c", startsAt: ago, format: "2D", updatedAt: ago });
  await db.insert(schema.channelListings).values({ showId: id, channel: "DISTRICT", scrapedAt: ago });
}
await db.insert(schema.clicks).values({ showId: "old-clicked", channel: "DISTRICT", createdAt: ago });
await deleteEndedShows();
const left = (await db.select({ id: schema.shows.id }).from(schema.shows).where(like(schema.shows.id, "old-%"))).map((x) => x.id);
ok(left.join() === "old-clicked", "ended shows removed unless clicked or reported", left);
await db.insert(schema.seatMaps).values([{ showId: "old-map", result: { state: "unavailable", reason: "busy" }, expiresAt: ago }, { showId: show.showId, result: { state: "unavailable", reason: "busy" }, expiresAt: ago }]).onConflictDoNothing();
await deleteOldSeatMaps();
const maps = (await db.select().from(schema.seatMaps)).map((m) => m.showId);
ok(!maps.includes("old-map") && maps.includes(show.showId), "maps of started or unknown shows are removed, coming ones kept", maps);

// ---- /go: only ever a front page ----
const { GET: go } = await import("../app/go/[showId]/route");
const to = async (id: string, on?: string) => {
  const res = await go(new Request(`http://x/go/${id}${on ? `?on=${on}` : ""}`), { params: Promise.resolve({ showId: id }) });
  return `${res.status} ${res.headers.get("location")}`;
};
const landings = [
  [show.showId, "DISTRICT", "https://www.district.in/movies"],
  [show.showId, "PVR_DIRECT", "https://www.pvrcinemas.com/"],
  [show.showId, "BMS", "https://in.bookmyshow.com/"],
  [other.showId, "CHAIN_SITE", "https://www.cinepolisindia.com/"],
  [show.showId, "CHAIN_SITE", "/"],
  [other.showId, "PVR_DIRECT", "/"],
  [show.showId, "https://evil.example", "/"],
  [show.showId, undefined, "/"],
  ["no-such-show", "DISTRICT", "/"],
] as const;
const off: unknown[] = [];
for (const [id, on, url] of landings) {
  const got = await to(id, on);
  if (got !== `302 ${url}`) off.push([on, got]);
}
ok(!off.length, "/go sends each place to its front page and anything else home", off);
await new Promise((done) => setTimeout(done, 300));
const logged = async (id: string, channel: string) =>
  (await db.select().from(schema.clicks).where(and(eq(schema.clicks.showId, id), eq(schema.clicks.channel, channel)))).length;
ok((await logged(show.showId, "BMS")) === 1 && (await logged(other.showId, "CHAIN_SITE")) === 1 && (await logged(other.showId, "PVR_DIRECT")) === 0, "clicks are logged with the place chosen");

// while another connection holds up writes to the click log
const before = await logged(show.showId, "DISTRICT");
const holder = new pg.Client({ connectionString: testUrl.href });
await holder.connect();
await holder.query("BEGIN; LOCK TABLE clicks IN EXCLUSIVE MODE");
const t = performance.now();
const res = await go(new Request("http://x/go?on=DISTRICT"), { params: Promise.resolve({ showId: show.showId }) });
const ms = performance.now() - t;
await new Promise((done) => setTimeout(done, 300));
ok(res.status === 302 && ms < 250 && (await logged(show.showId, "DISTRICT")) === before, "/go redirects at once while the click log is locked", [res.status, ms]);
await holder.query("ROLLBACK");
await new Promise((done) => setTimeout(done, 500));
ok((await logged(show.showId, "DISTRICT")) === before + 1, "the click is logged once the lock clears");
ok((await to("%00", "DISTRICT")) === "302 /" && (await to("a\0b", "DISTRICT")) === "302 /", "a show id Postgres would refuse goes home");

// ---- several writers at once ----
await clearState();
const owners = await Promise.all(Array.from({ length: 20 }, () => claim("district:race:1")));
ok(owners.filter(Boolean).length === 1, "of 20 simultaneous claims one wins", owners.filter(Boolean).length);
await release("district:race:1", owners.find(Boolean)!);
ok((await claim("district:race:1")) === null && !!(await claim("district:race:1", { force: true })), "fresh data is not claimed again unless forced");

await clearState();
await spend("district", HOURLY_BUDGET.district - 5);
const taken = await Promise.allSettled(Array.from({ length: 20 }, () => takeRequest("district")));
ok(taken.filter((x) => x.status === "fulfilled").length === 5, "simultaneous requests cannot overdraw the hour", taken.filter((x) => x.status === "fulfilled").length);
await clearState();

const many = Array.from({ length: 3000 }, (_, i) => ({
  id: `bulk-${String(i).padStart(5, "0")}`, movieId: "test-film-hindi", cinemaId: other.cinemaId, startsAt: Date.now() + 3_600_000 + i * 1000,
  format: "2D", language: "Hindi", channel: "DISTRICT", deepLink: null,
  seats: { GOLD: { price: 250, fee: 30 }, AAA: { price: 250, fee: 30 } },
}));
const writers = await Promise.allSettled([many, [...many].reverse(), many.slice(500), [...many.slice(0, 2500)].reverse()].map((part) => saveShows(part)));
const bulk = (await cityListings("testville")).filter((x) => x.showId.startsWith("bulk-"));
ok(writers.every((w) => w.status === "fulfilled") && bulk.length === 3000, "overlapping writers do not deadlock", [writers.find((w) => w.status === "rejected"), bulk.length]);
ok(bulk[0].classes.map((c) => c.name).join() === "Gold,Aaa" && typeof bulk[0].startsAt === "number" && typeof bulk[0].scrapedAt === "number", "times come back as numbers, equal prices keep the source's order", bulk[0]);
ok((await cityListings("testville", ["test-film-english"])).every((x) => x.movieId === "test-film-english"), "asking for one film gives only that film");

// ---- the listings kept in memory ----
const price = async () => (await cityListings("testville")).find((x) => x.showId === "bulk-00000")?.classes[0].base;
const outside = new pg.Client({ connectionString: testUrl.href });
await outside.connect();
await price();
await outside.query(`UPDATE channel_listings SET raw = '{"seats":{"GOLD":{"price":199,"fee":30}}}' WHERE show_id = 'bulk-00000'`);
ok((await price()) === 250, "an unchanged city is answered from memory");
await outside.query(`INSERT INTO fetch_state (key, ok_at, shows_at) VALUES ($1, $2, $2)`, [`district:testville:${day}`, Date.now()]);
ok((await price()) === 199, "a fetch by another process is seen at once");
await outside.end();

const [offer] = await loadOffers();
await db.update(schema.offers).set({ validTill: Date.now() + 700 }).where(eq(schema.offers.id, offer.id));
forget("offers");
const has = async () => (await loadOffers()).some((o) => o.id === offer.id);
const earlier = await has();
await new Promise((done) => setTimeout(done, 900));
ok(earlier && !(await has()), "an offer that expires while kept in memory is not used");

// ---- scheduled jobs: one at a time, and within a time limit ----
await clearState();
await db.delete(schema.jobRuns);
const [one, two] = await Promise.all([runJob("offers"), runJob("offers")]);
ok([one, two].filter((x) => x.summary === "already running").length === 1, "the same job does not run twice at once", [one.summary, two.summary]);
await db.insert(schema.jobRuns).values({ job: "shows", startedAt: Date.now() - 60_000, ok: -1 });
await db.insert(schema.fetchState).values({ key: "job:shows", lockedUntil: Date.now() - 1, owner: "dead" });
reset();
const limited = await runJob("shows", 0);
const runs = await db.select().from(schema.jobRuns).where(eq(schema.jobRuns.job, "shows"));
ok(limited.ok && limited.summary.includes("out of time") && calls.length === 0, "over a time limit, running out of time is not a failure", limited);
ok(runs.length === 2 && runs.every((x) => x.ok !== -1 && x.finishedAt), "a killed run neither blocks the next one nor stays 'running'", runs);
const cut = await refreshNow("testville", day, { force: true, deadline: Date.now() - 1 });
const [state] = await db.select().from(schema.fetchState).where(eq(schema.fetchState.key, `district:testville:${day}`));
ok(!!cut?.outOfTime && state.lockedUntil === 0 && !state.failedAt, "a fetch cut off by its deadline frees its lock and blames nobody", [cut, state]);

// ---- the hosted site only reads ----
const { collectSeats } = await import("../lib/live/seats");
const { sourceFetch } = await import("../ingest/source-fetch");
await clearState();
await db.delete(schema.seatMaps);
await db.delete(schema.jobRuns);
const coming = (await cityListings("testville")).filter((x) => x.startsAt > Date.now() && !x.showId.startsWith("bulk-"));
const seen = coming.find((x) => x.chain === "PVR_INOX" && x.format === "2D")!;
const map = { state: "ok" as const, map: { checkedAt: Date.now() - 12 * 60_000, cols: 1, areas: [] } };
await db.insert(schema.seatMaps).values({ showId: seen.showId, result: map, fetchedAt: map.map.checkedAt, expiresAt: 0 });
process.env.VERCEL = "1";
reset();
const hosted = await seats(seen.showId);
ok(hosted.body.state === "ok" && hosted.body.saved === true && hosted.body.map.checkedAt === map.map.checkedAt, "hosted: a 12-minute-old map is shown, marked as saved", hosted.body);
await db.update(schema.seatMaps).set({ fetchedAt: Date.now() - 61 * 60_000 });
ok((await seats(seen.showId)).body.reason === "no-copy", "hosted: a map over an hour old is not shown");
process.env.CRON_SECRET = "test-secret";
const viaCollector = await seats(seen.showId);
ok(viaCollector.body.state === "ok" && !viaCollector.body.saved && asCollector === "Bearer test-secret" && calls.join() === "collector", "hosted: opening a show asks the collector for its map", [viaCollector.body, calls]);
ok(!!viaCollector.cdn?.includes("s-maxage=60") && viaCollector.cache === "no-store", "hosted: the CDN keeps a fresh map a minute, browsers do not", viaCollector);
mode = "down";
await db.update(schema.seatMaps).set({ fetchedAt: Date.now() - 12 * 60_000 });
const older = await seats(seen.showId);
ok(older.body.saved === true && !older.cdn, "hosted: collector down, the older map is shown as saved, not kept by the CDN", older);
await db.delete(schema.seatMaps);
const none = await seats(seen.showId);
ok(none.body.reason === "busy" && !none.cdn, "hosted: collector down and no map: 'busy', which offers another try", none);
mode = "ok";
await db.insert(schema.seatMaps).values({ showId: seen.showId, result: map, fetchedAt: Date.now() - 60_000, expiresAt: Date.now() + 60_000 });
reset();
ok((await seats(seen.showId)).body.state === "ok" && calls.length === 0, "hosted: a map a minute old is served from the database");
delete process.env.CRON_SECRET;
ok((await refreshNow("testville", day, { force: true })) === null, "hosted: no forced fetch");
ok((await ensureFresh("testville", day)).state === "old", "hosted: no data is 'old', never 'loading' or 'failed'");
await db.insert(schema.fetchState).values({ key: `district:testville:${day}`, okAt: Date.now() - 2 * 3_600_000 });
ok((await ensureFresh("testville", day)).state === "fresh", "hosted: two hours old is normal");
for (const job of ["shows", "nightly", "seats", "india"] as const) {
  const result = await runJob(job, 60_000);
  ok(result.summary.includes("this host does not fetch") && !result.summary.includes("ERROR"), `hosted: the ${job} job skips District`, result.summary);
}
const gate = await sourceFetch("district", "https://www.district.in/movies", () => ({})).then(() => "sent", (e: Error) => e.message);
ok(gate.includes("does not fetch"), "hosted: the last gate refuses a District request", gate);
ok(calls.length === 0, "hosted: not one request left this process", calls);
delete process.env.VERCEL;

// ---- scheduled seat maps, against the fake District ----
const { pickShows } = await import("../lib/live/pick-seats");
const at = Date.now();
const cand = (showId: string, city: string, cinemaId: string, filmShows: number, more: object = {}) => ({ showId, city, cinemaId, filmShows, startsAt: at + 3_600_000, fetchedAt: null as number | null, ...more });
const picked = pickShows(
  [
    cand("a1", "a", "c1", 9), cand("a2", "a", "c1", 9), cand("a3", "a", "c1", 9), cand("a4", "a", "c2", 5),
    cand("b1", "b", "c3", 1, { fetchedAt: at - 60_000 }), cand("b2", "b", "c4", 1), cand("b3", "b", "c5", 9, { fetchedAt: at - 3_600_000 }),
    cand("soon", "b", "c6", 99, { startsAt: at + 60_000 }), cand("far", "b", "c7", 99, { startsAt: at + 9 * 3_600_000 }),
  ],
  at, 20,
);
ok(picked.join() === "a1,b3,a2,b2,a4,b1", "seat choice: cities take turns, busy films first, two a cinema, fresh maps last, window kept", picked);
ok(pickShows([cand("x", "a", "c1", 1), cand("y", "a", "c2", 1)], at, 1).length === 1, "seat choice: never more than asked for");

// the 403 above left this process cooling down: move the clock past it
const clock = Date.now;
Date.now = () => clock() + 31 * 60_000;
// the fake shows are tomorrow: bring them into the window, in a popular city
await db.delete(schema.seatMaps);
await db.delete(schema.shows).where(like(schema.shows.id, "bulk-%"));
await db.update(schema.cinemas).set({ city: "mumbai" });
await db.update(schema.shows).set({ startsAt: Date.now() + 3 * 3_600_000 });
await clearState();
reset();
const run1 = await collectSeats(Date.now() + 60_000, 2);
const stored = await db.select().from(schema.seatMaps);
ok(run1 === "asked=2 stored=2" && count("select-seat") === 2 && stored.length === 2 && stored.every((m) => m.fetchedAt > 0), "the seats job reads and stores what it was allowed", [run1, calls]);
reset();
ok((await collectSeats(Date.now() + 10_000)).includes("out of time") && calls.length === 0, "it starts nothing it could not finish in time", calls);
await db.delete(schema.seatMaps);
mode = "refuse";
reset();
const run2 = await collectSeats(Date.now() + 60_000, 3).then(() => "resolved", (e: Error) => e.message);
ok(count("select-seat") === 1 && run2.includes("refused") && (await blockedSources()).has("district"), "it stops at the first refusal", [run2, calls]);
reset();
ok((await collectSeats(Date.now() + 60_000)).includes("refusing") && calls.length === 0, "and asks nothing while District refuses", calls);
mode = "ok";
Date.now = clock;

// ---- all of India: every other city, once a day ----
Date.now = () => clock() + 62 * 60_000; // past the refusal above
await clearState();
await db.delete(schema.requestBudget);
await db.update(schema.cities).set({ popular: 1 });
const town = { lat: 10, lng: 10, popular: 0, updatedAt: 0 };
await db.insert(schema.cities).values([
  { ...town, slug: "bigtown", name: "Bigtown", districtKey: "testville", cinemaCount: 9 },
  { ...town, slug: "smalltown", name: "Smalltown", districtKey: "testville", cinemaCount: 1 },
  { ...town, slug: "nowhere", name: "Nowhere", districtKey: null, cinemaCount: 5 },
]);
const asked = async () => (await db.select().from(schema.fetchState).where(like(schema.fetchState.key, "district:%town:%"))).sort((a, b) => (a.okAt ?? 0) - (b.okAt ?? 0));
reset();
const india1 = await runJob("india");
const first = await asked();
ok(india1.ok && india1.summary.includes("cities=2") && first.length === 4 && first[0].key.includes("bigtown"), "the india job reads each city's two days, most cinemas first", [india1, first.map((x) => x.key)]);
reset();
const india2 = await runJob("india");
ok(india2.ok && india2.summary.includes("cities=0") && calls.length === 0, "and leaves them alone for the rest of the day", [india2, calls]);
await clearState();
await db.delete(schema.requestBudget);
await db.insert(schema.requestBudget).values({ key: `district:${Math.floor(Date.now() / 3_600_000)}`, used: 900 });
reset();
const india3 = await runJob("india");
ok(india3.ok && india3.summary.includes("share is used up") && calls.length === 0, "it stops at its share of the hour", [india3, calls]);
await clearState();
await db.delete(schema.requestBudget);
mode = "refuse";
reset();
const india4 = await runJob("india");
ok(!india4.ok && calls.length === 1, "and at the first refusal", [india4, calls]);
mode = "ok";
Date.now = clock;

await (db as unknown as { $client: pg.Pool }).$client.end();
await holder.end();
await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
await admin.end();
console.log(fail ? `\n${fail} failed` : "\nall refresh assertions passed");
process.exit(fail ? 1 : 0);
