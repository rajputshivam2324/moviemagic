// Which cities we cover: District's list. Resumable: cities get coordinates a batch at a time and are kept for two weeks.
import { eq, getTableColumns, inArray, sql } from "drizzle-orm";
import { db, schema, now } from "../db/client";
import { NCR_DISTRICT_KEYS, NCR_SLUG, POPULAR } from "../lib/live/popular";
import { slugify } from "../lib/extract";
import { BudgetSpent } from "./budget";
import { districtCityInfo, districtCityKeys } from "./district-direct";
import { chunks } from "./persist";
import { forget } from "../lib/live/context";

const REFRESH_MS = 14 * 86_400_000;
const ALIAS: Record<string, string> = { bangalore: "bengaluru", "mysore": "mysuru", "gurugram": NCR_SLUG, "mangalore": "mangaluru" };
const NCR = new Set([...NCR_DISTRICT_KEYS, "noida-ext", "noida-extn"]);

export const citySlug = (name: string): string => {
  const s = slugify(name);
  return NCR.has(s) ? NCR_SLUG : (ALIAS[s] ?? s);
};

const titleOf = (slug: string) => slug.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

type Row = typeof schema.cities.$inferInsert;

async function saveAll(rows: Row[]): Promise<void> {
  const columns = getTableColumns(schema.cities);
  const set = Object.fromEntries(
    Object.entries(columns).filter(([k]) => k !== "slug").map(([k, c]) => [k, sql.raw(`excluded.${c.name}`)]),
  );
  await db.insert(schema.cities).values(rows).onConflictDoUpdate({ target: schema.cities.slug, set });
  forgetCities();
}

const save = (row: Row) => saveAll([row]);

function forgetCities(): void {
  forget("city:");
  forget("cities");
}

export async function refreshCities(deadline: number): Promise<{ total: number; looked: number; pending: number; failed: number }> {
  const keys = await districtCityKeys();
  const known = new Map((await db.select().from(schema.cities)).map((c) => [c.slug, c]));
  const ts = now();

  const rows = new Map<string, Row>();
  const popular = new Map(POPULAR.map((p) => [p.slug, p]));
  const row = (slug: string, name: string): Row => {
    let r = rows.get(slug);
    if (!r) {
      const seed = popular.get(slug);
      const old = known.get(slug);
      r = {
        slug, name: seed?.name ?? name,
        lat: seed?.lat ?? old?.lat ?? null, lng: seed?.lng ?? old?.lng ?? null,
        pvrNames: old?.pvrNames ?? seed?.pvrNames ?? null, districtKey: seed?.districtKey ?? null,
        cinemaCount: old?.cinemaCount ?? 0, popular: seed ? 1 : 0, updatedAt: old?.updatedAt ?? 0,
      };
      rows.set(slug, r);
    }
    return r;
  };

  for (const p of POPULAR) row(p.slug, p.name);
  for (const key of keys) {
    const slug = citySlug(key);
    const r = row(slug, titleOf(slug));
    // a popular city keeps its preset key; otherwise prefer the key that is the slug
    if (!popular.has(slug) && (!r.districtKey || key === slug)) r.districtKey = key;
  }

  // District-only facts (count, coordinates) cost two requests a city
  const due = [...rows.values()].filter((r) => r.districtKey && !popular.has(r.slug) && ts - (r.updatedAt ?? 0) > REFRESH_MS);
  let looked = 0;
  let failed = 0;
  const workers = Array.from({ length: 5 }, async () => {
    for (let r = due.shift(); r && Date.now() < deadline; r = due.shift()) {
      try {
        const info = await districtCityInfo(r.districtKey!);
        r.lat ??= info.at?.lat ?? null;
        r.lng ??= info.at?.lng ?? null;
        r.cinemaCount = info.cinemas;
        r.updatedAt = now();
        looked++;
        await save(r);
      } catch (e) {
        if (e instanceof BudgetSpent) return; // the rest next time
        failed++;
      }
    }
  });
  await Promise.all(workers);

  for (const r of rows.values()) if (popular.has(r.slug)) r.updatedAt = ts;
  // without coordinates there is nothing we can ask for yet
  const placed = [...rows.values()].filter((r) => r.lat != null).sort((a, b) => (a.slug < b.slug ? -1 : 1));
  for (const part of chunks(placed)) await saveAll(part);
  const gone = [...known.keys()].filter((s) => !rows.has(s));
  if (gone.length) await db.delete(schema.cities).where(inArray(schema.cities.slug, gone));
  forgetCities();
  return { total: rows.size, looked, pending: due.length, failed };
}

export async function setCinemaCount(slug: string, n: number): Promise<void> {
  if (n <= 0) return;
  await db.update(schema.cities).set({ cinemaCount: n }).where(eq(schema.cities.slug, slug));
  forgetCities();
}
