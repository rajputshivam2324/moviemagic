// One city's District shows for one day (times and prices come together).
import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db/client";
import {
  districtCatalog, districtDeepLink, districtLanguages, districtSeats, districtSessions, districtStartsAt,
  DISTRICT_FEE_ESTIMATE, type DistrictCinema, type DistrictMovie,
} from "@/ingest/district-direct";
import { removeVanished, saveCinemas, saveMovies, saveShows, type ShowRecord } from "@/ingest/persist";
import { cinemaKey, detectChain, makeShowKey, movieKey, type NormCinema } from "@/ingest/types";
import type { CityRow } from "@/lib/data/cities";
import { NCR_CITIES, NCR_SLUG } from "./popular";
import { dayStartIST } from "@/lib/format";
import { checkDeadline, memo, tooManyFailed, type FetchContext, type FetchStats } from "./context";

const HOUR = 3_600_000;
const RADIUS_KM = 40;
const FILMS_AT_ONCE = 3; // as many as District's request slots

function km(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180;
  const x = (bLng - aLng) * rad * Math.cos(((aLat + bLat) / 2) * rad);
  return Math.hypot(x, (bLat - aLat) * rad) * 6371;
}

/** District returns everything around a point; keep what belongs to this city. */
export function inCity(c: DistrictCinema, city: { slug: string; lat: number | null; lng: number | null }): boolean {
  const i = c.cinemaInfo;
  if (!i?.name) return false;
  if (city.slug === NCR_SLUG) return NCR_CITIES.includes(i.city ?? "");
  if (i.latitude == null || i.longitude == null || city.lat == null || city.lng == null) return false;
  return km(city.lat, city.lng, i.latitude, i.longitude) <= RADIUS_KM;
}

const chainOf = (chainKey: string | undefined, name: string) => {
  const k = (chainKey ?? "").toUpperCase();
  if (k === "PVR" || k === "INOX") return "PVR_INOX";
  if (k === "CARNIVAL" || k === "MIRAJ") return "CARNIVAL";
  return k || detectChain(name);
};

/** Which stored shows a successful fetch of `day` is allowed to remove: the
 *  part of that day District would still list if it were there. */
export function removalWindow(day: string) {
  const start = dayStartIST(day);
  return and(gte(schema.shows.startsAt, start + 5 * HOUR), lt(schema.shows.startsAt, start + 24 * HOUR))!;
}

/** Films we already list here, so one that left the city's page still gets checked. */
async function listedFilms(city: string, day: string): Promise<DistrictMovie[]> {
  const { raw } = schema.channelListings;
  const rows = await db
    .selectDistinct({ mv: sql<string | null>`${raw}->>'mv'`, name: sql<string | null>`${raw}->>'name'` })
    .from(schema.shows)
    .innerJoin(schema.channelListings, and(eq(schema.channelListings.showId, schema.shows.id), eq(schema.channelListings.channel, "DISTRICT")))
    .innerJoin(schema.cinemas, eq(schema.cinemas.id, schema.shows.cinemaId))
    .where(and(eq(schema.cinemas.city, city), removalWindow(day)));
  const out = new Map<string, DistrictMovie>();
  for (const { mv, name } of rows) if (mv && name) out.set(mv, { id: mv, name, posterUrl: null });
  return [...out.values()];
}

export async function fetchDistrictCity(city: CityRow, day: string, ctx: FetchContext, stats: FetchStats): Promise<void> {
  if (!city.districtKey || city.lat == null || city.lng == null) return;
  const at = { lat: city.lat, lng: city.lng };
  const key = city.districtKey;
  const catalog = await memo(`district:catalog:${key}`, HOUR, () => districtCatalog(key));
  const films = new Map([...(await listedFilms(city.slug, day)), ...catalog].map((m) => [m.id, m]));
  stats.units = films.size;

  const keep = new Set<string>();
  const checked = new Set<string>();
  const failed = new Set<string>();

  const oneFilm = async (film: DistrictMovie) => {
    checkDeadline(ctx);
    const languages = await memo(`district:lang:${key}:${film.id}`, HOUR, () => districtLanguages(film.id, key, at));
    const keys = languages.map((l) => movieKey(film.name, l.language));
    try {
      for (const { language, frmtid } of languages) {
        checkDeadline(ctx);
        const mKey = movieKey(film.name, language);
        const cinemas: NormCinema[] = [];
        const records: ShowRecord[] = [];
        for (const c of await districtSessions(film.id, frmtid, key, at, day)) {
          if (!inCity(c, city)) continue;
          const name = c.cinemaInfo!.name!;
          const chain = chainOf(c.cinemaInfo!.chainKey, name);
          const cinemaId = cinemaKey(chain, name, city.slug);
          cinemas.push({ key: cinemaId, name, chain, city: city.slug });
          for (const s of c.sessions ?? []) {
            const startsAt = districtStartsAt(s);
            if (!(startsAt > Date.now())) continue;
            const prices = districtSeats(s);
            const format = (s.scrnFmt || "2D").toUpperCase();
            const id = makeShowKey(cinemaId, mKey, startsAt, format);
            keep.add(id); // listed, even if sold out
            records.push({
              id, movieId: mKey, cinemaId, startsAt, format, language, channel: "DISTRICT",
              deepLink: districtDeepLink(s, frmtid, film.id),
              seats: Object.keys(prices).length
                ? Object.fromEntries(Object.entries(prices).map(([k, price]) => [k, { price, fee: DISTRICT_FEE_ESTIMATE }]))
                : null,
              extra: { mv: film.id, name: film.name },
            });
          }
        }
        if (!records.length) continue;
        await saveMovies([{ key: mKey, title: film.name, language, posterUrl: film.posterUrl }]);
        await saveCinemas(cinemas);
        await saveShows(records);
        const priced = records.filter((r) => r.seats).length;
        stats.shows += records.length;
        stats.priced += priced;
        if (priced) await ctx.written();
      }
      for (const k of keys) checked.add(k);
    } catch (e) {
      for (const k of keys) failed.add(k);
      throw e;
    }
  };

  // a few films at a time, each to completion: shows appear early, and a run that
  // stops for time or budget keeps what it has finished
  const queue = [...films.values()];
  const results: PromiseSettledResult<void>[] = [];
  await Promise.all(
    Array.from({ length: FILMS_AT_ONCE }, async () => {
      for (let film = queue.shift(); film; film = queue.shift()) results.push(...(await Promise.allSettled([oneFilm(film)])));
    }),
  );
  checkDeadline(ctx);
  // only films whose every call succeeded may lose shows
  const scope = [...checked].filter((k) => !failed.has(k));
  if (scope.length)
    await removeVanished(
      "DISTRICT",
      and(
        inArray(schema.shows.movieId, scope),
        inArray(schema.shows.cinemaId, db.select({ id: schema.cinemas.id }).from(schema.cinemas).where(eq(schema.cinemas.city, city.slug))),
        removalWindow(day),
      )!,
      keep,
    );
  tooManyFailed(results, "films", stats);
}
