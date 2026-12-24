// The one place offers and gift-card deals are read for pricing and listings,
// so nothing expired or stale can slip in through a second query.
import { cache } from "react";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { offerFromRow, gcFromRow, type Offer, type GCDeal } from "@/lib/engine/solver";
import { GC_MAX_AGE_MS } from "@/lib/engine/fresh";
import { memo } from "@/lib/live/context";

export type LoadedOffer = Offer & { lastVerified: number | null };
export type LoadedGc = GCDeal & { fetchedAt: number; sourceUrl: string | null };

// Rows are kept for a minute; expiry and age are judged each time they are read.
const KEEP_MS = 60_000;

export const loadOffers = cache(async (): Promise<LoadedOffer[]> => {
  const rows = await memo("offers", KEEP_MS, async () => db.select().from(schema.offers).where(eq(schema.offers.status, "ACTIVE")).orderBy(schema.offers.id));
  const now = Date.now();
  return rows.filter((r) => r.validTill == null || r.validTill >= now).map((r) => ({ ...offerFromRow(r), lastVerified: r.lastVerified }));
});

export const loadGcDeals = cache(async (): Promise<LoadedGc[]> => {
  const rows = await memo("gc", KEEP_MS, async () => db.select().from(schema.gcDeals).orderBy(schema.gcDeals.id));
  const oldest = Date.now() - GC_MAX_AGE_MS;
  return rows.filter((r) => r.fetchedAt >= oldest).map((r) => ({ ...gcFromRow(r), fetchedAt: r.fetchedAt, sourceUrl: r.sourceUrl }));
});
