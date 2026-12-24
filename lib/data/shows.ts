// The only query that reads shows for pricing. District is the one show source.
import { and, eq, gt, isNotNull, lt, inArray, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { bookableDays, dayStartIST } from "@/lib/format";
import { readStates, stateKey } from "@/lib/live/state";
import { seatClasses, type SeatClass } from "./seats";

export interface Listing {
  showId: string;
  movieId: string;
  cinemaId: string;
  cinemaName: string;
  chain: string;
  city: string;
  startsAt: number;
  format: string;
  scrapedAt: number;
  classes: SeatClass[]; // cheapest first; empty when no price is stored
}

type Cinema = { id: string; key: string; name: string; chain: string; city: string };
const { shows, channelListings: l, cinemas } = schema;
// cinema ids are long slugs repeated in thousands of rows: ship ten characters instead
const shortKey = (id: typeof cinemas.id | typeof shows.cinemaId) => sql<string>`left(md5(${id}), 10)`;
const cinemaColumns = { id: cinemas.id, key: shortKey(cinemas.id), name: cinemas.name, chain: cinemas.chain, city: cinemas.city };
const district = and(eq(l.showId, shows.id), eq(l.channel, "DISTRICT"));

/** The database is far away and charges for what it sends, so one row carries
 *  every show of a film that shares a cinema and a price list, and cinema names
 *  are read once, apart. */
async function select(where: SQL | undefined, names: PromiseLike<Cinema[]>): Promise<Listing[]> {
  const own = sql<string | null>`case when ${l.basePerTicket} is not null then (${l.raw}->'seats')::text end`;
  // the show's own price list is only needed by rows whose listing has none
  const fallback = sql<string | null>`case when ${l.basePerTicket} is not null and json_typeof(${l.raw}->'seats') is distinct from 'object' then ${shows.seatClasses}::text end`;
  const [rows, found] = await Promise.all([
    db
      .select({
        cinema: shortKey(shows.cinemaId), movieId: shows.movieId, format: shows.format, scrapedAt: l.scrapedAt,
        base: l.basePerTicket, fee: l.feePerTicket, own, fallback,
        times: sql<string>`string_agg(${shows.id} || ' ' || ${shows.startsAt}, ',')`,
      })
      .from(shows)
      .innerJoin(l, district)
      .innerJoin(cinemas, eq(cinemas.id, shows.cinemaId))
      .where(where)
      .groupBy(shows.cinemaId, shows.movieId, shows.format, l.scrapedAt, l.basePerTicket, l.feePerTicket, own, fallback),
    names,
  ]);
  const byKey = new Map(found.map((c) => [c.key, c]));
  const out: Listing[] = [];
  for (const { cinema: key, movieId, format, scrapedAt, base, fee, own, fallback, times } of rows) {
    const cinema = byKey.get(key);
    if (!cinema) continue;
    const seats = own ? (JSON.parse(own) as unknown) : null;
    const classes = seatClasses(fallback ? JSON.parse(fallback) : null, base, fee, seats ? { seats } : null);
    for (const show of times.split(",")) {
      const space = show.indexOf(" ");
      out.push({
        showId: show.slice(0, space), movieId, cinemaId: cinema.id, cinemaName: cinema.name, chain: cinema.chain, city: cinema.city,
        startsAt: Number(show.slice(space + 1)), format, scrapedAt, classes,
      });
    }
  }
  return out.sort((a, b) => a.startsAt - b.startsAt || (a.showId < b.showId ? -1 : 1));
}

const horizon = () => dayStartIST(bookableDays()[6]) + 86_400_000;

const upcoming = (city: string, until: number, movieIds?: string[]) =>
  and(eq(cinemas.city, city), gt(shows.startsAt, Date.now()), lt(shows.startsAt, until), movieIds && inArray(shows.movieId, movieIds));

const loadCity = (city: string, until: number, movieIds?: string[]) =>
  select(upcoming(city, until, movieIds), db.select(cinemaColumns).from(cinemas).where(eq(cinemas.city, city)));

// A city's shows are kept in this process until its fetch_state timestamps move,
// which is what every fetch does, so a refresh is seen at once. The age limits
// only cover changes made some other way.
const MAX_CITIES = 10;
const KEEP_MS = 5 * 60_000;
const KEEP_RUNNING_MS = 10_000; // loaded while a fetch was writing
const kept = new Map<string, { stamp: string; at: number; running: boolean; listings: Promise<Listing[]> }>();

/** After this process writes shows. Cinema ids end in their city's slug, so only
 *  the cities written to are dropped; no ids means all of them. */
export function forgetListings(cinemaIds?: string[]): void {
  for (const city of kept.keys()) if (!cinemaIds || cinemaIds.some((id) => id.endsWith(`-${city}`))) kept.delete(city);
}

async function cached(city: string, fill: boolean): Promise<Listing[] | null> {
  if (!fill && !kept.has(city)) return null; // nothing to check the age of
  const until = horizon();
  const states = [...(await readStates(bookableDays().map((day) => stateKey(city, day)))).values()];
  const now = Date.now();
  const running = states.some((s) => s.lockedUntil > now);
  const stamp = `${until}|${states.map((s) => `${s.key} ${s.showsAt} ${s.okAt} ${s.failedAt}`).sort().join("|")}`;
  const hit = kept.get(city);
  if (hit && hit.stamp === stamp && now - hit.at < (!hit.running ? KEEP_MS : running ? KEEP_RUNNING_MS : 0)) return hit.listings;
  if (!fill) return null;
  const entry = { stamp, at: now, running, listings: loadCity(city, until) };
  kept.delete(city);
  kept.set(city, entry); // newest last
  if (kept.size > MAX_CITIES) kept.delete(kept.keys().next().value!);
  entry.listings.catch(() => kept.get(city) === entry && kept.delete(city));
  return entry.listings;
}

/** A city's upcoming shows for the coming week. Asking for some films only reads
 *  those from the database, unless the whole city is already at hand. */
export async function cityListings(city: string, movieIds?: string[], keepUnpriced = false): Promise<Listing[]> {
  const all = (await cached(city, !movieIds)) ?? (await loadCity(city, horizon(), movieIds));
  const now = Date.now();
  const wanted = movieIds && new Set(movieIds);
  return all.filter((x) => x.startsAt > now && (keepUnpriced || x.classes.length) && (!wanted || wanted.has(x.movieId)));
}

/** The cinemas with a priced show coming, for counting them. */
export const cityCinemas = (city: string): Promise<{ id: string; name: string }[]> =>
  db
    .selectDistinct({ id: cinemas.id, name: cinemas.name })
    .from(shows)
    .innerJoin(l, district)
    .innerJoin(cinemas, eq(cinemas.id, shows.cinemaId))
    .where(and(upcoming(city, horizon()), isNotNull(l.basePerTicket)));

/** One show, priced or not, started or not. */
export const showListing = async (showId: string): Promise<Listing | null> =>
  /^[A-Za-z0-9_-]{1,80}$/.test(showId)
    ? ((
        await select(
          eq(shows.id, showId),
          db.select(cinemaColumns).from(cinemas).innerJoin(shows, eq(shows.cinemaId, cinemas.id)).where(eq(shows.id, showId)),
        )
      )[0] ?? null)
    : null;
