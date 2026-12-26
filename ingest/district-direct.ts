// District (district.in) over plain HTTP.
//   /movies/{city}-movie-tickets          → the city's films (JSON-LD list with posters)
//   GET /gw/consumer/movies/v1/movie/details?content_id=N  → language_format[] (frmtid per language)
//   GET .../v1/movie/sessions?movieCode=…&date=…&latitude&longitude → nearbyCinemas[] + farCinemas[]
// The API places results by latitude/longitude; city_key alone does not.
import { sourceFetch } from "./source-fetch";
import { titleCase } from "../lib/labels";
import type { SeatArea, SeatMapResult } from "../lib/data/view-types";

const BASE = "https://www.district.in";
const GLOBAL = "version=3&site_id=1&channel=ANDROIDAPPINSIDER&child_site_id=1&platform=district";
export const DISTRICT_FEE_ESTIMATE = 30; // District shows its real fee only after login

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

export interface Place {
  lat: number;
  lng: number;
}

const headers = ({ lat, lng }: Place) => ({
  "content-type": "application/json",
  api_source: "district",
  "x-app-type": "ed_web",
  "x-request-id": crypto.randomUUID(),
  "x-guest-token": `${Date.now()}_${Math.floor(Math.random() * 1e18)}_${Math.random().toString(36).slice(2, 34)}`,
  "x-country-id": "1",
  "x-user-lat": String(lat),
  "x-user-lng": String(lng),
  "x-gps-lat": String(lat),
  "x-gps-lng": String(lng),
  referer: `${BASE}/movies`,
  "user-agent": UA,
});

const page = (url: string) => sourceFetch("district", url, () => ({ headers: { "user-agent": UA } }));

async function api<T>(path: string, query: string, at: Place): Promise<T> {
  const text = await sourceFetch("district", `${BASE}/gw/consumer/movies/v1${path}?${query}&${GLOBAL}`, () => ({ headers: headers(at) }));
  return JSON.parse(text) as T;
}

export interface DistrictMovie {
  id: string;
  name: string;
  posterUrl: string | null;
}

export function parseCatalog(html: string): DistrictMovie[] {
  const out = new Map<string, DistrictMovie>();
  const item = /"url":"https:\/\/www\.district\.in\/movies\/[a-z0-9-]+-MV(\d{5,7})","name":"((?:[^"\\]|\\.)+)"(?:,"image":"([^"]+)")?/g;
  for (const [, id, name, image] of html.matchAll(item))
    if (!out.has(id)) out.set(id, { id, name: JSON.parse(`"${name}"`) as string, posterUrl: image?.startsWith("https://") ? image : null });
  return [...out.values()];
}

/** Films listed for a city page; an unknown key answers 404. */
export async function districtCatalog(cityKey: string): Promise<DistrictMovie[]> {
  const movies = parseCatalog(await page(`${BASE}/movies/${cityKey}-movie-tickets`));
  if (!movies.length) throw new Error(`district: no films listed for ${cityKey}`);
  return movies;
}

export async function districtLanguages(mvId: string, cityKey: string, at: Place): Promise<{ language: string; frmtid: string }[]> {
  const res = await api<{ data?: { language_format?: { language?: string; format?: string }[] } }>(
    "/movie/details",
    `slug=default&city_key=${cityKey}&content_id=${mvId}&latitude=${at.lat}&longitude=${at.lng}&cinemaOrderLogic=3`,
    at,
  );
  if (!res.data) throw new Error("district: no film details in the answer");
  return (res.data.language_format ?? []).flatMap((e) => (e.format && e.language ? [{ language: e.language, frmtid: e.format }] : []));
}

interface Session {
  sid: string;
  cid: number;
  mid: string;
  showTime: string; // UTC, without a zone
  showTimeISO?: string; // the same instant with +05:30
  scrnFmt?: string;
  areas?: { label?: string; code?: string; price?: number; sAvail?: number }[];
}

export interface DistrictCinema {
  cinemaInfo?: { name?: string; chainKey?: string; address?: string; city?: string; latitude?: number; longitude?: number };
  sessions?: Session[];
}

/** showTime is UTC: reading it as IST puts every show 5.5 hours early. */
export function districtStartsAt(s: { showTime: string; showTimeISO?: string }): number {
  return Date.parse(s.showTimeISO ?? `${s.showTime}Z`);
}

/** Bookable seat classes and their price; a sold-out class is not a price. */
export function districtSeats(s: Session): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of s.areas ?? []) {
    if (!(typeof a.price === "number" && a.price > 0) || a.sAvail === 0) continue;
    const label = (a.label ?? a.code ?? "SEAT").toUpperCase();
    if (!(label in out) || a.price < out[label]) out[label] = Math.round(a.price);
  }
  return out;
}

export function districtDeepLink(s: Session, frmtid: string, mvId: string): string {
  return (
    `${BASE}/seat-layout/${frmtid}?encsessionid=${s.cid}-${s.sid}-${String(s.mid).toLowerCase()}-${s.cid}` +
    `&type=MOVIES&contentid=${mvId}&freeseating=false&fromsessions=true`
  );
}

export async function districtSessions(
  mvId: string, frmtid: string, cityKey: string, at: Place, day: string,
): Promise<DistrictCinema[]> {
  const res = await api<{ pageData?: { nearbyCinemas?: DistrictCinema[]; farCinemas?: DistrictCinema[] } }>(
    "/movie/sessions",
    `movieCode=${frmtid}&city_key=${cityKey}&content_id=${mvId}&date=${day}&latitude=${at.lat}&longitude=${at.lng}&cinemaOrderLogic=3&platform=district_native`,
    at,
  );
  if (!res.pageData) throw new Error("district: no session list in the answer");
  return [...(res.pageData.nearbyCinemas ?? []), ...(res.pageData.farCinemas ?? [])];
}

// ---------- seat map (a public read; it holds no seats) ----------

export interface SeatRef {
  cinemaId: string;
  sessionId: string;
  movieCode: string;
  contentId: string;
  formatCode: string;
}

/** The ids inside a stored District show link. The link itself is never fetched or shown. */
export function districtSeatRef(link: string | null): SeatRef | null {
  if (!link) return null;
  try {
    const u = new URL(link);
    const [cinemaId, sessionId, movieCode] = (u.searchParams.get("encsessionid") ?? "").split("-");
    const ref = {
      cinemaId, sessionId, movieCode: (movieCode ?? "").toUpperCase(),
      contentId: u.searchParams.get("contentid") ?? "", formatCode: u.pathname.split("/").pop() ?? "",
    };
    const ok = u.hostname === "www.district.in" && /^\d+$/.test(cinemaId) && /^\d+$/.test(ref.contentId)
      && [sessionId, ref.movieCode].every((v) => /^[A-Za-z0-9_]+$/.test(v ?? "")) && /^[A-Za-z0-9_~]+$/.test(ref.formatCode);
    return ok ? ref : null;
  } catch {
    return null;
  }
}

export async function districtSeatLayout(ref: SeatRef, at: Place, cityKey: string, day: string, attempts?: number): Promise<unknown> {
  const body = JSON.stringify({
    cinemaId: Number(ref.cinemaId), sessionId: ref.sessionId, screenOnTop: true, freeSeating: false, screenFormat: "2D",
    moviecode: ref.movieCode, config: { socialDistancing: 1 }, contentId: Number(ref.contentId), cityKey,
    sessionDate: day, fetchSessions: true, movieFormatCode: ref.formatCode,
  });
  const text = await sourceFetch(
    "district", `${BASE}/gw/consumer/movies/v1/select-seat?${GLOBAL.replace("ANDROIDAPPINSIDER", "web")}`,
    () => ({ method: "POST", headers: headers(at), body }), "seats", attempts,
  );
  return JSON.parse(text);
}

interface RawLayout {
  freeSeating?: boolean;
  seatLayout?: {
    colAreas?: {
      objArea?: {
        AreaCode?: string;
        AreaDesc?: string;
        AreaPrice?: number;
        objRow?: { PhyRowId?: string; objSeat?: { GridSeatNum?: number; SeatStatus?: string; displaySeatNumber?: string }[] }[];
      }[];
    };
  };
  cinemaInfo?: { sessions?: { sid?: string; areas?: { code?: string; label?: string; price?: number }[] }[] };
}

/** District lists areas and rows back first. Only status "0" is a free seat. */
export function parseSeatMap(raw: unknown, sessionId: string, checkedAt = Date.now()): SeatMapResult {
  const r = (raw ?? {}) as RawLayout;
  if (r.freeSeating) return { state: "unavailable", reason: "free-seating" };
  const labels = new Map((r.cinemaInfo?.sessions?.find((s) => String(s.sid) === sessionId)?.areas ?? []).map((a) => [a.code, a]));
  const areas: SeatArea[] = [];
  let cols = 0;
  for (const a of r.seatLayout?.colAreas?.objArea ?? []) {
    const known = labels.get(a.AreaCode);
    const price = Math.round(a.AreaPrice || known?.price || 0);
    const rows = (a.objRow ?? []).flatMap((row) => {
      const seats = (row.objSeat ?? []).flatMap((s) =>
        typeof s.GridSeatNum === "number"
          ? [{ col: s.GridSeatNum, label: String(s.displaySeatNumber ?? ""), free: s.SeatStatus === "0" }]
          : [],
      );
      for (const s of seats) cols = Math.max(cols, s.col);
      return seats.length ? [{ label: String(row.PhyRowId ?? ""), seats }] : [];
    });
    const all = rows.flatMap((row) => row.seats);
    if (!(price > 0) || !all.length) continue;
    const name = titleCase(String(known?.label ?? a.AreaDesc ?? a.AreaCode ?? "Seats").toUpperCase());
    areas.push({ name, price, free: all.filter((s) => s.free).length, total: all.length, rows });
  }
  return areas.length ? { state: "ok", map: { checkedAt, cols, areas } } : { state: "unavailable", reason: "not-offered" };
}

// ---------- which cities District covers, and where they are ----------

export async function districtCityKeys(): Promise<string[]> {
  const xml = await page("https://cdn.district.in/sitemap/sitemap-cinema-city.xml");
  return [...new Set([...xml.matchAll(/\/movies\/cinemas-in-([a-z0-9-]+)<\/loc>/g)].map((m) => m[1]))];
}

/** Cinema count and coordinates of a city, from its cinema pages (two requests). */
export async function districtCityInfo(cityKey: string): Promise<{ cinemas: number; at: Place | null }> {
  const html = await page(`${BASE}/movies/cinemas-in-${cityKey}`);
  const links = [...new Set([...html.matchAll(/\/movies\/[a-z0-9-]+-CD\d+/g)].map((m) => m[0]))];
  if (!links.length) return { cinemas: 0, at: null };
  const geo = (await page(`${BASE}${links[0]}`)).match(/"GeoCoordinates","latitude":(-?\d+(?:\.\d+)?),"longitude":(-?\d+(?:\.\d+)?)/);
  return { cinemas: links.length, at: geo ? { lat: Number(geo[1]), lng: Number(geo[2]) } : null };
}
