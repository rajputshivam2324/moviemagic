// The writer for everything scraped: films, cinemas, shows and their prices.
// Batched upserts. Rows go in key order, so two writers overlapping take their row
// locks in the same order and cannot deadlock.
import { and, eq, gt, inArray, lt, notExists, notInArray, sql, type SQL } from "drizzle-orm";
import { db, schema, now } from "../db/client";
import { forget } from "../lib/live/context";
import { forgetListings } from "../lib/data/shows";
import type { IngestResult, NormCinema, NormMovie } from "./types";

const BATCH = 1000; // Postgres takes 65,535 parameters a statement; a row here uses at most 8
export const chunks = <T>(items: T[], size = BATCH): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

const byKey = <T>(rows: Map<string, T>): T[] => [...rows.keys()].sort().map((k) => rows.get(k)!);

export async function saveMovies(movies: NormMovie[]): Promise<void> {
  const rows = new Map(movies.map((m) => [m.key, m]));
  for (const part of chunks(byKey(rows)))
    await db
      .insert(schema.movies)
      .values(part.map((m) => ({ id: m.key, title: m.title, language: m.language ?? null, posterUrl: m.posterUrl ?? null, updatedAt: now() })))
      .onConflictDoUpdate({
        target: schema.movies.id,
        // a source without a poster or language must not erase the one we have
        set: {
          title: sql`excluded.title`,
          language: sql`coalesce(excluded.language, ${schema.movies.language})`,
          posterUrl: sql`coalesce(excluded.poster_url, ${schema.movies.posterUrl})`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  forget("movies");
}

export async function saveCinemas(cinemas: NormCinema[]): Promise<void> {
  const rows = new Map(cinemas.map((c) => [c.key, c]));
  for (const part of chunks(byKey(rows)))
    await db
      .insert(schema.cinemas)
      .values(part.map((c) => ({ id: c.key, name: c.name, chain: c.chain, city: c.city, updatedAt: now() })))
      .onConflictDoUpdate({
        target: schema.cinemas.id,
        set: { name: sql`excluded.name`, chain: sql`excluded.chain`, city: sql`excluded.city`, updatedAt: sql`excluded.updated_at` },
      });
}

export interface ShowRecord {
  id: string;
  movieId: string;
  cinemaId: string;
  startsAt: number;
  format: string;
  language: string | null;
  channel: string;
  deepLink: string | null;
  /** seat class → ₹ and fee; null while the price is not known yet */
  seats: Record<string, { price: number; fee: number }> | null;
  extra?: Record<string, unknown>; // kept on the listing (source ids)
}

const cheapest = (seats: ShowRecord["seats"]) =>
  seats ? Object.values(seats).sort((a, b) => a.price + a.fee - (b.price + b.fee))[0] : undefined;

/** Upsert shows and their listing. An unpriced show never wipes a known price. */
export async function saveShows(records: ShowRecord[]): Promise<void> {
  // two screens can start the same film together: one row, the cheaper price
  const unique = new Map<string, ShowRecord>();
  for (const r of records) {
    const key = `${r.id}|${r.channel}`;
    const seen = unique.get(key);
    const better = !seen || (r.seats && (!seen.seats || cheapest(r.seats)!.price < cheapest(seen.seats)!.price));
    if (better) unique.set(key, r);
  }
  const all = byKey(unique);
  const ts = now();
  const showRow = (r: ShowRecord) => ({
    id: r.id, movieId: r.movieId, cinemaId: r.cinemaId, startsAt: r.startsAt, format: r.format, language: r.language,
    seatClasses: r.seats ? Object.fromEntries(Object.entries(r.seats).map(([k, v]) => [k, v.price])) : null,
    updatedAt: ts,
  });
  const listingRow = (r: ShowRecord) => ({
    showId: r.id,
    channel: r.channel,
    basePerTicket: cheapest(r.seats)?.price ?? null,
    feePerTicket: cheapest(r.seats)?.fee ?? null,
    deepLink: r.deepLink,
    raw: { seats: r.seats, ...r.extra },
    scrapedAt: ts,
  });

  for (const part of chunks(all.filter((r) => r.seats))) {
    await db
      .insert(schema.shows)
      .values(part.map(showRow))
      .onConflictDoUpdate({
        target: schema.shows.id,
        set: { seatClasses: sql`excluded.seat_classes`, language: sql`excluded.language`, updatedAt: sql`excluded.updated_at` },
      });
    await db
      .insert(schema.channelListings)
      .values(part.map(listingRow))
      .onConflictDoUpdate({
        target: [schema.channelListings.showId, schema.channelListings.channel],
        set: {
          basePerTicket: sql`excluded.base_per_ticket`, feePerTicket: sql`excluded.fee_per_ticket`,
          deepLink: sql`excluded.deep_link`, raw: sql`excluded.raw`, scrapedAt: sql`excluded.scraped_at`,
        },
      });
  }
  for (const part of chunks(all.filter((r) => !r.seats))) {
    await db.insert(schema.shows).values(part.map(showRow)).onConflictDoNothing();
    await db.insert(schema.channelListings).values(part.map(listingRow)).onConflictDoNothing();
  }
  forgetListings([...new Set(all.map((r) => r.cinemaId))]);
}

/** Drop this channel's upcoming listings in a scope that the source no longer returns. */
export async function removeVanished(channel: string, scope: SQL, keep: Set<string>): Promise<number> {
  const { shows, channelListings: l } = schema;
  const rows = await db
    .select({ id: shows.id })
    .from(shows)
    .innerJoin(l, and(eq(l.showId, shows.id), eq(l.channel, channel)))
    .where(and(scope, gt(shows.startsAt, now()), notInArray(shows.id, [...keep])));
  const gone = rows.map((r) => r.id).sort();
  for (const part of chunks(gone, 5000)) {
    await db.delete(l).where(and(eq(l.channel, channel), inArray(l.showId, part)));
    await deleteOrphanShows(inArray(shows.id, part));
  }
  if (gone.length) forgetListings();
  return gone.length;
}

/** Remove show rows nothing points at any more: no listing, no click, no report. */
export async function deleteOrphanShows(where: SQL): Promise<void> {
  const { shows, channelListings, clicks, priceReports } = schema;
  await db.delete(shows).where(
    and(
      where,
      notExists(db.select({ x: sql`1` }).from(channelListings).where(eq(channelListings.showId, shows.id))),
      notExists(db.select({ x: sql`1` }).from(clicks).where(eq(clicks.showId, shows.id))),
      notExists(db.select({ x: sql`1` }).from(priceReports).where(eq(priceReports.showId, shows.id))),
    ),
  );
}

/** Ended shows go after two days, unless someone clicked or reported one. */
export async function deleteEndedShows(): Promise<number> {
  const { shows, channelListings: l, clicks, priceReports } = schema;
  const cutoff = now() - 2 * 86_400_000 - 4 * 3_600_000; // start time + a long film
  const old = and(
    lt(shows.startsAt, cutoff),
    notExists(db.select({ x: sql`1` }).from(clicks).where(eq(clicks.showId, shows.id))),
    notExists(db.select({ x: sql`1` }).from(priceReports).where(eq(priceReports.showId, shows.id))),
  );
  // one statement each way: no ids travel to us and back
  await db.delete(l).where(inArray(l.showId, db.select({ id: shows.id }).from(shows).where(old)));
  const { rowCount } = await db.delete(shows).where(old);
  return rowCount ?? 0;
}

/** Results from the manual BookMyShow browser adapter. */
export async function persistResult(res: IngestResult): Promise<{ movies: number; cinemas: number; shows: number }> {
  await saveMovies(res.movies);
  await saveCinemas(res.cinemas);
  await saveShows(
    res.shows.map((s) => ({
      id: s.showKey,
      movieId: s.movieKey,
      cinemaId: s.cinemaKey,
      startsAt: s.startsAtMs,
      format: s.format,
      language: s.language ?? null,
      channel: s.channel,
      deepLink: s.deepLink ?? null,
      seats: s.basePerTicket
        ? Object.fromEntries(
            Object.entries(Object.keys(s.seatClasses ?? {}).length ? s.seatClasses! : { SEAT: s.basePerTicket })
              .map(([k, price]) => [k, { price, fee: s.feePerTicket ?? 0 }]),
          )
        : null,
    })),
  );
  return { movies: res.movies.length, cinemas: res.cinemas.length, shows: res.shows.length };
}
