// The few things a visitor's request writes, and the lookups they need.
import { eq, inArray } from "drizzle-orm";
import { db, schema, now } from "@/db/client";

/** The cinema of a show, to know where its tickets can be booked. */
export async function showCinema(showId: string): Promise<{ chain: string; name: string } | null> {
  if (!/^[A-Za-z0-9-]{1,80}$/.test(showId)) return null; // also keeps bytes Postgres refuses out of the query
  const [row] = await db
    .select({ chain: schema.cinemas.chain, name: schema.cinemas.name })
    .from(schema.shows)
    .innerJoin(schema.cinemas, eq(schema.cinemas.id, schema.shows.cinemaId))
    .where(eq(schema.shows.id, showId));
  return row ?? null;
}

export async function recordClick(showId: string, channel: string): Promise<void> {
  await db.insert(schema.clicks).values({ showId, channel, createdAt: now() });
}

export async function insertPriceReport(report: { showId: string; channel: string; total: number; seats: number }): Promise<void> {
  await db.insert(schema.priceReports).values({
    showId: report.showId,
    channel: report.channel,
    reportedTotal: report.total,
    seatCount: report.seats,
    status: "PENDING",
    createdAt: now(),
  });
}

export async function existingOfferIds(ids: string[]): Promise<string[]> {
  ids = ids.filter((id) => !id.includes("\0"));
  if (!ids.length) return [];
  const rows = await db.select({ id: schema.offers.id }).from(schema.offers).where(inArray(schema.offers.id, ids));
  return rows.map((r) => r.id);
}
