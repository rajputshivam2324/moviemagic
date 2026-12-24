// PVR INOX direct API, plain HTTP.
//   POST /booking/content/city       → cities with cinema counts
//   POST /booking/content/cinemas    → output.c[] for the city named in body and header
//   POST /booking/content/csessions  {cid, dated: "yyyy-mm-dd"} → one day's shows + encrypted keys
//   POST /booking/ticketing/seatlayout {encrypted} → output.priceList per seat class, with convFee
import { sourceFetch } from "./source-fetch";
import { movieKey, titleFromSlug, type NormMovie } from "./types";

const API = "https://api3.pvrcinemas.com/api/v1";
const GEO = { lat: "0.000", lng: "0.000" };

async function post<T>(path: string, body: unknown, city = "Delhi"): Promise<T> {
  const text = await sourceFetch("pvr", `${API}${path}`, () => ({
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer",
      chain: "PVR",
      city,
      appversion: "1.0",
      platform: "WEBSITE",
      country: "INDIA",
      origin: "https://www.pvrcinemas.com",
      referer: "https://www.pvrcinemas.com/",
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    },
    body: JSON.stringify(body),
  }));
  const json = JSON.parse(text) as { result?: string; output?: T };
  if (json.result !== "success" || json.output == null) throw new Error(`pvr: ${path} answered ${json.result ?? "nothing"}`);
  return json.output;
}

export interface PvrCity {
  name: string;
  lat: number | null;
  lng: number | null;
  cinemaCount: number;
}

export async function pvrCities(): Promise<PvrCity[]> {
  const out = await post<Record<string, unknown>>("/booking/content/city", GEO);
  const byName = new Map<string, PvrCity>();
  for (const list of Object.values(out)) {
    if (!Array.isArray(list)) continue;
    for (const c of list as { name?: string; cinemaCount?: number; lat?: string; lng?: string }[]) {
      if (!c?.name || !(Number(c.cinemaCount) > 0)) continue;
      byName.set(c.name, { name: c.name, lat: Number(c.lat) || null, lng: Number(c.lng) || null, cinemaCount: Number(c.cinemaCount) });
    }
  }
  return [...byName.values()];
}

export interface PvrCinema {
  theatreId: string;
  name: string;
  cityName: string;
  address1?: string;
}

export async function pvrCinemas(city: string): Promise<PvrCinema[]> {
  const out = await post<{ c?: PvrCinema[] }>("/booking/content/cinemas", { city, ...GEO, text: "" }, city);
  return (out.c ?? []).map((c) => ({ ...c, cityName: c.cityName || city }));
}

export interface PvrShow {
  movieKey: string;
  startsAt: number;
  format: string;
  language: string | null;
  filmId: string;
  screenId: string;
  encrypted: string;
}

interface Session {
  movieId: string;
  screenId: number;
  showDate: string;
  showTimeStamp: number;
  status: number; // 1 available, 2 filling fast, 3 housefull, 0 lapsed
  filmFormat?: string;
  language?: string;
  encrypted?: string;
}

interface MovieSessions {
  movieRe: { filmName?: string; films?: { filmId: string; filmCommonName?: string; language?: string }[]; miv?: string };
  experienceSessions?: { experienceKey?: string; shows?: Session[] }[];
}

/** "insignia" + "3D" → "INSIGNIA 3D"; a plain screen is just its film format. */
export function pvrFormat(experience: string | undefined, filmFormat: string | undefined): string {
  const exp = (experience ?? "").toUpperCase().trim();
  const film = (filmFormat ?? "").toUpperCase().trim();
  if (!exp) return film || "2D";
  return film.includes("3D") && !exp.includes("3D") ? `${exp} 3D` : exp;
}

/** Shows of one cinema on one day. */
export async function pvrSessions(cinema: PvrCinema, day: string): Promise<{ movies: NormMovie[]; shows: PvrShow[] }> {
  const out = await post<{ cinemaMovieSessions?: MovieSessions[] }>(
    "/booking/content/csessions",
    { cid: String(cinema.theatreId), cineType: "", cineTypeQR: "", city: cinema.cityName, dated: day, ...GEO, qr: "NO" },
    cinema.cityName,
  );
  if (!Array.isArray(out.cinemaMovieSessions)) throw new Error("pvr: no session list in the answer");
  const movies = new Map<string, NormMovie>();
  const shows: PvrShow[] = [];
  for (const entry of out.cinemaMovieSessions) {
    // one entry covers every language of a film; each show says which variant it is
    const variants = new Map((entry.movieRe?.films ?? []).map((f) => [String(f.filmId), f]));
    for (const exp of entry.experienceSessions ?? []) {
      for (const s of exp.shows ?? []) {
        if (s.showDate !== day || (s.status !== 1 && s.status !== 2) || !s.showTimeStamp || !s.encrypted) continue;
        const film = variants.get(String(s.movieId));
        const raw = film?.filmCommonName || entry.movieRe?.filmName || "";
        const language = film?.language || s.language || null;
        if (!raw) continue;
        const title = titleFromSlug(raw.toLowerCase().replace(/\s+/g, "-"));
        const key = movieKey(title, language);
        if (!movies.has(key)) movies.set(key, { key, title, language, posterUrl: null });
        shows.push({
          movieKey: key,
          startsAt: s.showTimeStamp,
          format: pvrFormat(exp.experienceKey, s.filmFormat),
          language,
          filmId: String(s.movieId),
          screenId: String(s.screenId),
          encrypted: s.encrypted,
        });
      }
    }
  }
  return { movies: [...movies.values()], shows };
}

export type SeatPrices = Record<string, { price: number; fee: number }>;

export async function pvrPrices(encrypted: string, city: string): Promise<SeatPrices> {
  const out = await post<{ priceList?: Record<string, { price: string; convFee?: number }> }>(
    "/booking/ticketing/seatlayout",
    { dated: null, encrypted, onPage: false, layoutType: "NEW" },
    city,
  );
  const prices: SeatPrices = {};
  for (const [code, p] of Object.entries(out.priceList ?? {})) {
    const label = code.replace(/^[A-Z]{2,3}-/, "").trim(); // "CR-CLASSIC ROWS" → "CLASSIC ROWS"
    const next = { price: Math.round(Number(p.price)), fee: Math.round(p.convFee ?? 0) };
    if (next.price > 0 && (!prices[label] || next.price + next.fee < prices[label].price + prices[label].fee)) prices[label] = next;
  }
  return prices;
}

/** PVR prices differ by screen and by time of day, so a looked-up price is only
 *  reused within the same screen, film variant, format, date and time band. */
export function priceKey(theatreId: string, day: string, s: Pick<PvrShow, "filmId" | "format" | "screenId" | "startsAt">): string {
  const hour = new Date(s.startsAt + 5.5 * 3_600_000).getUTCHours();
  const band = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  return `${theatreId}|${s.filmId}|${s.format}|${s.screenId}|${day}|${band}`;
}
