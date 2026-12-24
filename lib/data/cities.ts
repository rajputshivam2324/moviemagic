// The cities we can show. Rows are filled by the nightly job; the popular ones
// are built in so a fresh database already works.
import { cache } from "react";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { POPULAR, NCR_SLUG } from "@/lib/live/popular";
import type { CityOption } from "./view-types";
import { memo } from "@/lib/live/context";

export type CityRow = typeof schema.cities.$inferSelect;
export const DEFAULT_CITY = NCR_SLUG;

const KEEP_MS = 60_000;

const seeded = (slug: string): CityRow | null => {
  const s = POPULAR.find((c) => c.slug === slug);
  return s ? { ...s, cinemaCount: 0, popular: 1, updatedAt: 0 } : null;
};

export const getCityRow = cache(async (slug: string): Promise<CityRow | null> => {
  if (typeof slug !== "string" || !/^[a-z0-9-]{2,60}$/.test(slug)) return null;
  return memo(`city:${slug}`, KEEP_MS, async () => {
    const [row] = await db.select().from(schema.cities).where(eq(schema.cities.slug, slug));
    return row ?? seeded(slug);
  });
});

const option = (c: Pick<CityRow, "slug" | "name" | "cinemaCount" | "popular">): CityOption => ({ slug: c.slug, name: c.name, cinemaCount: c.cinemaCount, popular: c.popular === 1 });

export async function cityOption(slug: string): Promise<CityOption> {
  return option((await getCityRow(slug)) ?? seeded(DEFAULT_CITY)!);
}

export const getCities = cache(async (): Promise<CityOption[]> => {
  const { slug, name, cinemaCount, popular, lat, districtKey } = schema.cities;
  const rows = await memo("cities", KEEP_MS, async () => db.select({ slug, name, cinemaCount, popular, lat, districtKey }).from(schema.cities));
  const have = new Set(rows.map((r) => r.slug));
  // only a city District serves and we can place on the map can be fetched
  const all = [...rows.filter((r) => r.lat != null && r.districtKey), ...POPULAR.filter((p) => !have.has(p.slug)).map((p) => seeded(p.slug)!)];
  return all
    .map(option)
    .sort((a, b) => Number(b.popular) - Number(a.popular) || b.cinemaCount - a.cinemaCount || a.name.localeCompare(b.name));
});
