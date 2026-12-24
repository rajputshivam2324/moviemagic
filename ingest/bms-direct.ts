// BookMyShow adapter — real Chrome (channel:"chrome") session, SSR mining + in-page API fetches.
//
// Cracked flow (all inside ONE browser context; CF challenge passes for top-level navs and XHRs):
//   1. goto homepage once (cf_clearance + bmsId cookies)
//   2. goto /explore/movies-delhi → SSR JSON-LD ItemList = full movie catalog {ET code, name, slug}
//   3. goto /buytickets/<slug>-delhi/movie-delhi-<ET>-MT/<yyyymmdd> per movie×date
//      → window.__INITIAL_STATE__ .showtimesFunctionalApi.queries["fetchPrimaryDynamic-*"].data.data
//        venue cards: venueCode, venueName, compCode chain, showtimesSections[].showtimes[].cta.additionalData
//        {show_session_id, show_time "21:15", format, screenAttr, company_code}
//   4. in-page GET /api/movies-data/seatlayout/v1/primary?eventCode&dateCode&regionCode=NCR&venueCode
//      → showTimes[] {sessionId, showTime, categories[]{priceCode, curPrice, priceDesc, availStatus}}
//   5. in-page GET /api/bms-offers/v2/surfacing-offers/msl/<ET>?fullSeatLayout=true&eventCode&venueCode
//      → BMS first-party offers (title text parsed conservatively)
//   deep link: https://in.bookmyshow.com/movies/delhi/seat-layout/<ET>/<venueCode>/<sessionId>/<yyyymmdd>
import type { IngestResult, NormCinema, NormMovie, NormShow } from "./types";
import { CITY, cinemaKey, makeShowKey, movieKey } from "./types";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";

const BMS_FEE_ESTIMATE = 30; // BMS fees vary per venue; verified via booking funnel later

interface BmsOffer {
  id: string;
  title: string;
  desc: string;
  venueCode?: string;
}

let browser: Browser | null = null;
let ctx: BrowserContext | null = null;
let page: Page | null = null;

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

async function launch(): Promise<Page> {
  browser = await chromium.launch({
    headless: true,
    channel: "chrome" as never,
    args: ["--disable-blink-features=AutomationControlled", "--no-sandbox", "--disable-dev-shm-usage"],
  });
  ctx = await browser.newContext({ userAgent: UA, locale: "en-IN", viewport: { width: 1366, height: 900 }, timezoneId: "Asia/Kolkata" });
  page = await ctx.newPage();
  await page.goto("https://in.bookmyshow.com/", { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.waitForTimeout(2_000);
  return page;
}

async function close() {
  await browser?.close().catch(() => {});
  browser = null;
  ctx = null;
  page = null;
}

// catalog from the explore SSR (top-level nav → CF-safe)
async function catalog(p: Page): Promise<{ et: string; name: string; slug: string }[]> {
  await p.goto("https://in.bookmyshow.com/explore/movies-delhi", { waitUntil: "domcontentloaded", timeout: 90_000 });
  const items = await p.evaluate(() => {
    const out: { et: string; name: string; slug: string }[] = [];
    for (const s of [...document.querySelectorAll('script[type="application/ld+json"]')]) {
      try {
        const ld = JSON.parse(s.textContent ?? "");
        if (ld?.["@type"] !== "ItemList" || !ld?.itemListElement) continue;
        for (const it of ld.itemListElement) {
          const m = /\/movies\/([a-z0-9-]+)\/ET(\d{6,10})/.exec(it?.url ?? "");
          if (m) out.push({ slug: m[1], name: it?.name ?? m[1], et: `ET${m[2]}` });
        }
      } catch {}
    }
    return out;
  });
  const seen = new Map<string, { et: string; name: string; slug: string }>();
  for (const it of items) if (!seen.has(it.et)) seen.set(it.et, it);
  return [...seen.values()];
}

// one (movie, date) SSR page → venues + raw sessions
interface RawVenue {
  venueCode: string;
  venueName: string;
  compCode: string;
  sessions: { sid: string; time: string; format: string; screenAttr: string; company: string; label: string }[];
}

async function showsForDate(p: Page, slug: string, et: string, date: string): Promise<RawVenue[]> {
  const ymd = date.replaceAll("-", "");
  const url = `https://in.bookmyshow.com/buytickets/${slug}-delhi/movie-delhi-${et}-MT/${ymd}`;
  const res = await p.goto(url, { waitUntil: "domcontentloaded", timeout: 90_000 });
  if (!res || res.status() !== 200) return [];
  await p.waitForTimeout(1_800);
  return await p.evaluate(() => {
    const state = (window as unknown as Record<string, unknown>).__INITIAL_STATE__ as
      | { showtimesFunctionalApi?: { queries?: Record<string, { data?: { data?: unknown } }> } }
      | undefined;
    const queries = state?.showtimesFunctionalApi?.queries ?? {};
    const key = Object.keys(queries).find((k) => k.startsWith("fetchPrimaryDynamic"));
    const payload = (key && queries[key]?.data?.data) as Record<string, unknown> | undefined;
    if (!payload) return [];
    type Sess = { sid: string; time: string; format: string; screenAttr: string; company: string; label: string };
    type V = { venueCode: string; venueName: string; compCode: string; sessions: Sess[] };
    const venues: V[] = [];
    const byCode = new Map<string, V>();
    const seenSess = new Set<string>(); // "venueCode|sid" — SSR repeats venue-card subtrees
    // iterative walk (no named function bindings — tsx/esbuild injects __name into evaluate and breaks)
    type Frame = { node: unknown; venue: V | null };
    const stack: Frame[] = [{ node: payload, venue: null }];
    while (stack.length) {
      const { node, venue: currentVenue } = stack.pop() as Frame;
      if (!node || typeof node !== "object") continue;
      if (Array.isArray(node)) {
        for (const n of node) stack.push({ node: n, venue: currentVenue });
        continue;
      }
      const rec = node as Record<string, unknown>;
      const add = rec.additionalData as Record<string, unknown> | undefined;
      // venue card: carries venueCode + venueName — everything inside it belongs to this venue
      let childVenue = currentVenue;
      if (add && typeof add.venueCode === "string" && typeof add.venueName === "string" && typeof add.show_session_id !== "string") {
        const code = add.venueCode as string;
        let card = byCode.get(code);
        if (!card) {
          card = { venueCode: code, venueName: add.venueName as string, compCode: "", sessions: [] };
          venues.push(card);
          byCode.set(code, card);
        }
        childVenue = card;
      }
      // showtime CTA (analytics carries show_session_id inside the venue subtree)
      const an = ((rec.analytics ?? (rec.cta as Record<string, unknown> | undefined)?.analytics ?? {})) as Record<string, unknown>;
      if (an && an.show_session_id && childVenue) {
        const dk = `${childVenue.venueCode}|${an.show_session_id}`;
        if (!seenSess.has(dk)) {
          seenSess.add(dk);
          childVenue.sessions.push({
            sid: String(an.show_session_id),
            time: String(an.show_time ?? ""),
            format: String(an.format ?? ""),
            screenAttr: String(an.screenAttr ?? ""),
            company: String(an.company_code ?? ""),
            label: String(an.label ?? ""),
          });
        }
      }
      for (const v of Object.values(rec)) stack.push({ node: v, venue: childVenue });
    }
    return venues;
  });
}

// per venue+date: per-session per-class prices
interface PrimarySession {
  sessionId: string;
  showTimeCode: string;
  categories: { priceCode: string; curPrice: string; priceDesc: string; availStatus: string }[];
}

async function primaryPrices(p: Page, et: string, date: string, venueCode: string): Promise<{ sessions: PrimarySession[]; eventLang: string } | null> {
  const ymd = date.replaceAll("-", "");
  const url = `https://in.bookmyshow.com/api/movies-data/seatlayout/v1/primary?eventCode=${et}&dateCode=${ymd}&regionCode=NCR&venueCode=${venueCode}`;
  try {
    const data = await p.evaluate(async (u) => {
      const r = await fetch(u, { headers: { accept: "application/json" } });
      if (!r.ok) return null;
      return await r.json();
    }, url);
    const sessions = (data?.data?.showTimes as PrimarySession[] | undefined) ?? [];
    const eventLang = String(data?.data?.eventData?.eventLang ?? "");
    return { sessions, eventLang };
  } catch {
    return null;
  }
}

// msl surfacing-offers: needs BMS's full header set (x-app-code/x-platform/region) — bare fetch → 400 #107
async function mslOffers(p: Page, et: string, venueCodes: string[]): Promise<BmsOffer[]> {
  const out = new Map<string, BmsOffer>();
  for (const venueCode of venueCodes) {
    const url = `https://in.bookmyshow.com/api/bms-offers/v2/surfacing-offers/msl/${et}?fullSeatLayout=true&eventCode=${et}&venueCode=${venueCode}`;
    try {
      const data = await p.evaluate(async (u) => {
        const cookie = Object.fromEntries(
          document.cookie.split("; ").map((c) => [c.slice(0, c.indexOf("=")), decodeURIComponent(c.slice(c.indexOf("=") + 1))]),
        );
        const h: Record<string, string> = {
          accept: "application/json",
          "x-app-code": "WEB",
          "x-platform": "WEB",
          "x-platform-code": "WEB",
          "x-region-code": "NCR",
          "x-region-slug": "delhi",
          "x-subregion-code": "DELHI",
          "x-location-selection": "manual",
          "x-latitude": "28.635308",
          "x-longitude": "77.22496",
          "x-segments": "",
        };
        for (const [k, v] of Object.entries(cookie)) if (k.toLowerCase() === "bmsid") h["x-bms-id"] = v;
        const r = await fetch(u, { headers: h });
        if (!r.ok) return null;
        return await r.json();
      }, url);
      const offers = (data?.data?.offers ?? []) as Array<Record<string, unknown>>;
      for (const o of offers) {
        const id = String(o.id ?? "");
        let title = "";
        let desc = "";
        const descArr = (o.description ?? []) as Array<{ leftText?: { data?: Array<{ components?: Array<{ type: string; text: string }> }> } }>;
        for (const block of descArr) {
          for (const d of block?.leftText?.data ?? []) {
            for (const c of d?.components ?? []) {
              if (c?.type === "text" && c?.text) {
                if (!title) title = String(c.text);
                else if (!desc) desc = String(c.text);
                else desc += " " + String(c.text);
              }
            }
          }
        }
        if (id && !out.has(id)) out.set(id, { id, title, desc, venueCode });
      }
    } catch {}
    await p.waitForTimeout(180);
  }
  return [...out.values()];
}

function detectChainFromVenue(name: string, compCode: string): string {
  const c = compCode.toUpperCase();
  if (c === "PVR" || c === "INOX") return "PVR_INOX";
  if (c === "CINEPOLIS" || c === "CP") return "CINEPOLIS";
  if (c === "CARNIVAL" || c === "MIRAJ") return "CARNIVAL";
  if (c === "WAVE") return "WAVE";
  if (name.includes("INOX")) return "PVR_INOX";
  if (name.includes("PVR")) return "PVR_INOX";
  if (name.includes("Cinepolis")) return "CINEPOLIS";
  return c || "OTHER";
}

// session-level company_code (e.g. "M2K", "WAVE", "MTCN") as chain fallback
function s0Company(v: { sessions: { company: string }[] }): string {
  return v.sessions[0]?.company ?? "";
}

function parseIstYmdHm(showTime: string, date: string): number {
  // show_time "21:15" + date "2026-11-13" → epoch ms IST
  const t = Date.parse(`${date}T${showTime}:00+05:30`);
  return Number.isNaN(t) ? 0 : t;
}

export async function scrapeBms(opts: { dates?: number; maxVenuesPerMovie?: number; maxMovies?: number } = {}): Promise<IngestResult> {
  const nDates = opts.dates ?? 5;
  const maxVenues = opts.maxVenuesPerMovie ?? 45;
  const maxMovies = opts.maxMovies ?? 6;

  const p = await launch();
  const debug: Record<string, unknown> = {};
  const movies = new Map<string, NormMovie>();
  const cinemas = new Map<string, NormCinema>();
  const shows: NormShow[] = [];
  const offersOut: BmsOffer[] = [];

  try {
    const cat = await catalog(p);
    debug.catalog = cat.length;
    const moviesScraped = cat.slice(0, maxMovies);

    for (const mv of moviesScraped) {
      const venuesByDate = new Map<string, RawVenue[]>();
      let primaryCalls = 0;

      for (let i = 0; i < nDates; i++) {
        const d = new Date(Date.now() + i * 86_400_000);
        const date = d.toISOString().slice(0, 10);
        let venues: RawVenue[] = [];
        try {
          venues = await showsForDate(p, mv.slug, mv.et, date);
        } catch (e) {
          debug[`shows-fail-${mv.et}-${date}`] = String(e).slice(0, 60);
          continue;
        }
        venuesByDate.set(date, venues);
        await p.waitForTimeout(600);
      }

      // venue → all sessions across dates; prices from primary per (venue, date)
      const venueCodes = new Map<string, string>();
      for (const [date, venues] of venuesByDate) {
        for (const v of venues) venueCodes.set(v.venueCode, v.venueName);
      }
      const venueList = [...venueCodes.entries()].slice(0, maxVenues);

      const primaryCache = new Map<string, PrimarySession[]>(); // venueCode|date
      let movieLanguage = "Hindi";
      for (const [venueCode] of venueList) {
        for (const [date] of venuesByDate) {
          const res = await primaryPrices(p, mv.et, date, venueCode);
          primaryCalls++;
          if (res?.sessions.length) {
            primaryCache.set(`${venueCode}|${date}`, res.sessions);
            if (res.eventLang) movieLanguage = res.eventLang;
          }
          await p.waitForTimeout(220);
        }
      }

      for (const [date, venues] of venuesByDate) {
        for (const v of venues) {
          const chain = detectChainFromVenue(v.venueName, v.compCode || s0Company(v));
          const cKey = cinemaKey(chain, v.venueName, CITY);
          if (!cinemas.has(cKey)) cinemas.set(cKey, { key: cKey, name: v.venueName, chain, city: CITY });

          const primary = primaryCache.get(`${v.venueCode}|${date}`) ?? [];
          const bySid = new Map(primary.map((s) => [s.sessionId, s]));

          for (const s of v.sessions) {
            const startsAtMs = parseIstYmdHm(s.time, date);
            if (!startsAtMs || startsAtMs < Date.now()) continue;
            const language = movieLanguage || "Hindi";
            const mKey = movieKey(mv.name, language);
            if (!movies.has(mKey)) movies.set(mKey, { key: mKey, title: mv.name, language });

            const classes: Record<string, number> = {};
            const ps = bySid.get(s.sid);
            if (ps) {
              for (const c of ps.categories) {
                const price = Math.round(Number(c.curPrice));
                if (price > 0) {
                  const label = (c.priceDesc || c.priceCode || "SEAT").toUpperCase();
                  if (!(label in classes) || price < classes[label]) classes[label] = price;
                }
              }
            }
            const prices = Object.values(classes);
            if (!prices.length) continue; // no verified price → skip (never guess)
            shows.push({
              showKey: makeShowKey(cKey, mKey, startsAtMs, s.format || s.screenAttr || "2D"),
              movieKey: mKey,
              cinemaKey: cKey,
              startsAtMs,
              format: (s.format || s.screenAttr || "2D").toUpperCase(),
              language,
              seatClasses: classes,
              channel: "BMS",
              basePerTicket: Math.min(...prices),
              feePerTicket: BMS_FEE_ESTIMATE,
              deepLink: `https://in.bookmyshow.com/movies/delhi/seat-layout/${mv.et}/${v.venueCode}/${s.sid}/${date.replaceAll("-", "")}`,
            });
          }
        }
      }

      // BMS offers (venue-scoped feed — scan up to 15 venues, merge unique ids)
      if (venueList.length) {
        const offs = await mslOffers(p, mv.et, venueList.map(([c]) => c).slice(0, 15));
        for (const o of offs) offersOut.push(o);
        debug[`offers-${mv.et}`] = offs.length;
      }

      debug[`movie-${mv.et}`] = { venues: venueList.length, shows: shows.length, primaryCalls };
    }
  } finally {
    await close();
  }

  debug.offers = offersOut.length;
  return { channel: "BMS", movies: [...movies.values()], cinemas: [...cinemas.values()], shows, debug: { ...debug, offersRaw: offersOut } };
}

// standalone smoke: npx tsx ingest/bms-direct.ts --smoke   (2 movies × 2 dates, small venue cap)
if (import.meta.main) {
  const smoke = process.argv.includes("--smoke");
  const r = await scrapeBms(smoke ? { dates: 2, maxMovies: 2, maxVenuesPerMovie: 6 } : { dates: 5 });
  const dbg = r.debug!;
  console.log(`[BMS] movies=${r.movies.length} cinemas=${r.cinemas.length} shows=${r.shows.length} offers=${dbg.offers}`);
  console.log(
    JSON.stringify(Object.fromEntries(Object.entries(dbg).filter(([k]) => !k.startsWith("offersRaw") && !k.startsWith("offers-"))), null, 1).slice(0, 900),
  );
  for (const s of r.shows.slice(0, 6)) {
    console.log(`  ${s.format} ${new Date(s.startsAtMs).toISOString()} ${JSON.stringify(s.seatClasses)} → ₹${s.basePerTicket}+${s.feePerTicket}/tkt ${s.deepLink?.replace("https://in.bookmyshow.com", "")}`);
  }
}
