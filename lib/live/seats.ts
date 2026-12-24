// A show's seat map, fetched only when someone opens the show. Kept for a minute
// in the database, and simultaneous visitors share one request.
import { and, eq, gt, lt } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { districtSeatLayout, districtSeatRef, parseSeatMap, type SeatRef } from "@/ingest/district-direct";
import { BudgetSpent, SourceBlocked } from "@/ingest/source-fetch";
import { dayKeyIST } from "@/lib/format";
import { getCityRow } from "@/lib/data/cities";
import type { SeatMapResult } from "@/lib/data/view-types";
import { blockSource, blockedSources } from "./state";

const KEEP_MS = 60_000;
const RETRY_MS = 15_000; // after a failed read

const pending = new Map<string, Promise<SeatMapResult>>();
const busy: SeatMapResult = { state: "unavailable", reason: "busy" };

async function store(showId: string, result: SeatMapResult, ms: number): Promise<SeatMapResult> {
  const set = { result, expiresAt: Date.now() + ms };
  await db.insert(schema.seatMaps).values({ showId, ...set }).onConflictDoUpdate({ target: schema.seatMaps.showId, set });
  return result;
}

async function load(showId: string, ref: SeatRef, citySlug: string, day: string): Promise<SeatMapResult> {
  const city = await getCityRow(citySlug);
  if (!city?.districtKey || city.lat == null || city.lng == null) return { state: "unavailable", reason: "not-offered" };
  if ((await blockedSources()).has("district")) return busy;
  try {
    const raw = await districtSeatLayout(ref, { lat: city.lat, lng: city.lng }, city.districtKey, day);
    return await store(showId, parseSeatMap(raw, ref.sessionId), KEEP_MS);
  } catch (e) {
    if (e instanceof BudgetSpent) return busy;
    if (e instanceof SourceBlocked) await blockSource("district", e.message);
    console.error(`[seats] ${showId}: ${e instanceof Error ? e.message : e}`);
    return await store(showId, busy, RETRY_MS);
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

  const offline = process.env.LIVE_FETCH?.toLowerCase() === "off";
  const [kept] = await db
    .select()
    .from(schema.seatMaps)
    .where(and(eq(schema.seatMaps.showId, showId), offline ? undefined : gt(schema.seatMaps.expiresAt, Date.now())));
  if (kept) return kept.result;
  if (offline) return busy;

  let work = pending.get(showId);
  if (!work) {
    work = load(showId, ref, show.city, dayKeyIST(show.startsAt)).finally(() => pending.delete(showId));
    pending.set(showId, work);
  }
  return work;
}

export async function deleteOldSeatMaps(): Promise<void> {
  await db.delete(schema.seatMaps).where(lt(schema.seatMaps.expiresAt, Date.now() - 3_600_000));
}
