// A show's seat map. A process that may ask District reads it when someone opens
// the show (kept two minutes, simultaneous visitors share one request) or on a
// schedule. The hosted site asks the collector to read it, and falls back to the
// stored map, with its age.
import { and, eq, gt, inArray, isNotNull, lt, notExists, sql } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { districtSeatLayout, districtSeatRef, parseSeatMap, type SeatRef } from "@/ingest/district-direct";
import { BudgetSpent, SourceBlocked } from "@/ingest/source-fetch";
import { dayKeyIST } from "@/lib/format";
import { getCityRow } from "@/lib/data/cities";
import type { SeatMapResult } from "@/lib/data/view-types";
import { blockSource, blockedSources } from "./state";
import { COLLECTOR_URL, mayAskDistrict } from "./host";
import { POPULAR } from "./popular";
import { pickShows, SEATS_AGAIN_MS, SEATS_FROM_MS, SEATS_PER_CINEMA, SEATS_UNTIL_MS } from "./pick-seats";

const KEEP_MS = 2 * 60_000;
const COLLECTOR_MS = 20_000; // a cold start and a slow answer
const RETRY_MS = 15_000; // after a failed read
const SHOW_SAVED_MS = 60 * 60_000; // the oldest stored map the hosted site shows
const PER_RUN = 60; // the most requests a scheduled run makes
const PER_CITY = 60; // candidates read per city, of which the run picks
const GAP_MS = 1_500;
const REQUEST_MS = 15_000; // a request's time limit: none is started closer than this to the deadline

const pending = new Map<string, Promise<SeatMapResult>>();
const busy: SeatMapResult = { state: "unavailable", reason: "busy" };

async function store(showId: string, result: SeatMapResult): Promise<SeatMapResult> {
  const set = { result, fetchedAt: Date.now(), expiresAt: Date.now() + KEEP_MS };
  await db.insert(schema.seatMaps).values({ showId, ...set }).onConflictDoUpdate({ target: schema.seatMaps.showId, set });
  return result;
}

/** A failed read holds off the next one, without losing a map already stored. */
async function holdOff(showId: string): Promise<SeatMapResult> {
  const expiresAt = Date.now() + RETRY_MS;
  await db
    .insert(schema.seatMaps)
    .values({ showId, result: busy, expiresAt })
    .onConflictDoUpdate({ target: schema.seatMaps.showId, set: { expiresAt } });
  return busy;
}

async function load(showId: string, ref: SeatRef, citySlug: string, day: string): Promise<SeatMapResult> {
  const city = await getCityRow(citySlug);
  if (!city?.districtKey || city.lat == null || city.lng == null) return { state: "unavailable", reason: "not-offered" };
  if ((await blockedSources()).has("district")) return busy;
  try {
    const raw = await districtSeatLayout(ref, { lat: city.lat, lng: city.lng }, city.districtKey, day);
    return await store(showId, parseSeatMap(raw, ref.sessionId));
  } catch (e) {
    if (e instanceof BudgetSpent) return busy;
    if (e instanceof SourceBlocked) await blockSource("district", e.message);
    console.error(`[seats] ${showId}: ${e instanceof Error ? e.message : e}`);
    return await holdOff(showId);
  }
}

/** The hosted site's way to a map: the collector (scripts/seat-server.ts) reads and stores it. */
async function askCollector(showId: string): Promise<SeatMapResult> {
  const secret = process.env.CRON_SECRET;
  if (!COLLECTOR_URL || !secret) return { state: "unavailable", reason: "no-copy" };
  try {
    const res = await fetch(`${COLLECTOR_URL}/seats/${showId}`, {
      method: "POST", headers: { authorization: `Bearer ${secret}` }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(COLLECTOR_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as SeatMapResult;
  } catch (e) {
    console.error(`[seats] collector: ${e instanceof Error ? e.message : e}`);
    return busy;
  }
}

/** null = no such show. Upstream ids come only from our own database. */
export async function getSeatMap(showId: string): Promise<SeatMapResult | null> {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(showId)) return null;
  const { shows, channelListings: l, cinemas } = schema;
  const [show] = await db
    .select({ startsAt: shows.startsAt, city: cinemas.city, link: l.deepLink })
    .from(shows)
    .innerJoin(cinemas, eq(cinemas.id, shows.cinemaId))
    .leftJoin(l, and(eq(l.showId, shows.id), eq(l.channel, "DISTRICT")))
    .where(eq(shows.id, showId));
  if (!show) return null;
  if (show.startsAt <= Date.now()) return { state: "unavailable", reason: "started" };
  const ref = districtSeatRef(show.link);
  if (!ref) return { state: "unavailable", reason: "not-offered" };

  const [kept] = await db.select().from(schema.seatMaps).where(eq(schema.seatMaps.showId, showId));
  if (kept && kept.expiresAt > Date.now() && kept.fetchedAt > Date.now() - KEEP_MS) return kept.result;
  const here = mayAskDistrict();
  let result: SeatMapResult = busy; // a read that just failed is not repeated yet
  if (!kept || kept.expiresAt <= Date.now()) {
    let work = pending.get(showId);
    if (!work) {
      work = (here ? load(showId, ref, show.city, dayKeyIST(show.startsAt)) : askCollector(showId)).finally(() => pending.delete(showId));
      pending.set(showId, work);
    }
    result = await work;
  }
  // no new map: an older one, with its age, beats none
  const failed = result.state === "unavailable" && (result.reason === "busy" || result.reason === "no-copy");
  if (failed && kept?.result.state === "ok" && kept.fetchedAt > Date.now() - SHOW_SAVED_MS) return { ...kept.result, saved: true };
  return result;
}

/** The shows worth reading now. The database ranks and trims first, so only a few
 *  hundred short rows travel; pickShows has the last word. */
async function candidates(now: number) {
  const { shows, channelListings: l, cinemas, seatMaps } = schema;
  const res = await db.execute<{ show_id: string; city: string; cinema_id: string; starts_at: string; film_shows: string; fetched_at: string | null }>(sql`
    with due as (
      select ${shows.id} as show_id, ${cinemas.city} as city, ${shows.cinemaId} as cinema_id, ${shows.startsAt} as starts_at,
        count(*) over (partition by ${cinemas.city}, ${shows.movieId}) as film_shows,
        ${seatMaps.fetchedAt} as fetched_at,
        case when ${seatMaps.fetchedAt} > ${now - SEATS_AGAIN_MS} then 1 else 0 end as have
      from ${shows}
      inner join ${l} on ${l.showId} = ${shows.id} and ${l.channel} = 'DISTRICT'
      inner join ${cinemas} on ${cinemas.id} = ${shows.cinemaId}
      left join ${seatMaps} on ${seatMaps.showId} = ${shows.id}
      where ${and(
        inArray(cinemas.city, POPULAR.map((c) => c.slug)),
        gt(shows.startsAt, now + SEATS_FROM_MS),
        lt(shows.startsAt, now + SEATS_UNTIL_MS),
        isNotNull(l.basePerTicket), // unpriced and sold-out shows have none
        isNotNull(l.deepLink),
      )}
        and coalesce(${seatMaps.result}->>'reason', '') not in ('not-offered', 'free-seating')
    ), per_cinema as (
      select *, row_number() over (partition by cinema_id order by have, film_shows desc, fetched_at nulls first, starts_at, show_id) as in_cinema from due
    ), per_city as (
      select *, row_number() over (partition by city order by have, film_shows desc, fetched_at nulls first, starts_at, show_id) as in_city
      from per_cinema where in_cinema <= ${SEATS_PER_CINEMA}
    )
    select show_id, city, cinema_id, starts_at, film_shows, fetched_at from per_city where in_city <= ${PER_CITY}`);
  return res.rows.map((r) => ({
    showId: r.show_id, city: r.city, cinemaId: r.cinema_id, startsAt: Number(r.starts_at),
    filmShows: Number(r.film_shows), fetchedAt: r.fetched_at == null ? null : Number(r.fetched_at),
  }));
}

/** Read and store seat maps for a bounded set of coming shows: one request at a
 *  time, spaced out, and nothing more after a refusal (which is thrown). */
export async function collectSeats(deadline: number, max = PER_RUN): Promise<string> {
  if ((await blockedSources()).has("district")) return "District is refusing us; nothing asked";
  const now = Date.now();
  const chosen = pickShows(await candidates(now), now, Math.min(max, PER_RUN));
  if (!chosen.length) return "no show needs a map";
  const { shows, channelListings: l, cinemas } = schema;
  const rows = await db
    .select({ showId: shows.id, startsAt: shows.startsAt, city: cinemas.city, link: l.deepLink })
    .from(shows)
    .innerJoin(cinemas, eq(cinemas.id, shows.cinemaId))
    .innerJoin(l, and(eq(l.showId, shows.id), eq(l.channel, "DISTRICT")))
    .where(inArray(shows.id, chosen));
  const byId = new Map(rows.map((r) => [r.showId, r]));

  let asked = 0;
  let stored = 0;
  let failures = 0;
  const report = (why?: string) => `asked=${asked} stored=${stored}${why ? ` (${why})` : ""}`;
  for (const showId of chosen) {
    const show = byId.get(showId);
    const ref = show && districtSeatRef(show.link);
    const city = show && (await getCityRow(show.city));
    if (!show || !ref || !city?.districtKey || city.lat == null || city.lng == null) continue;
    if (asked) await new Promise((r) => setTimeout(r, GAP_MS));
    if (Date.now() > deadline - REQUEST_MS) return report("out of time");
    if ((await blockedSources()).has("district")) return report("District is refusing us");
    asked++;
    try {
      // one attempt: a failed one waits for a later run
      const raw = await districtSeatLayout(ref, { lat: city.lat, lng: city.lng }, city.districtKey, dayKeyIST(show.startsAt), 1);
      await store(showId, parseSeatMap(raw, ref.sessionId));
      stored++;
      failures = 0;
    } catch (e) {
      if (e instanceof BudgetSpent) {
        asked--;
        return report("this hour's budget is used up");
      }
      if (e instanceof SourceBlocked) {
        await blockSource("district", e.message);
        throw new Error(report("District refused, stopping"));
      }
      await holdOff(showId);
      if (++failures >= 5) throw new Error(report(`5 failures in a row: ${e instanceof Error ? e.message : e}`));
    }
  }
  return report();
}

/** Maps of shows that have started (or are gone) are no use to anyone. */
export async function deleteOldSeatMaps(): Promise<number> {
  const { seatMaps, shows } = schema;
  const { rowCount } = await db
    .delete(seatMaps)
    .where(notExists(db.select({ x: sql`1` }).from(shows).where(and(eq(shows.id, seatMaps.showId), gt(shows.startsAt, Date.now())))));
  return rowCount ?? 0;
}
