// Normalization types shared by all channel adapters.
import { createHash } from "node:crypto";
import { slugify } from "../lib/extract";

export type Channel =
  | "BMS"
  | "DISTRICT"
  | "PVR_DIRECT"
  | "MAGICPIN"
  | "AMAZON_PAY"
  | "CHAIN_SITE"
  | "BOX_OFFICE";

export interface NormMovie {
  key: string;
  title: string;
  language?: string | null;
  posterUrl?: string | null;
}

export interface NormCinema {
  key: string;
  name: string;
  chain: string;
  city: string;
}

export interface NormShow {
  showKey: string;
  movieKey: string;
  cinemaKey: string;
  startsAtMs: number;
  format: string;
  language?: string | null;
  seatClasses: Record<string, number>;
  channel: Channel;
  basePerTicket?: number;
  feePerTicket?: number;
  deepLink?: string;
}

export interface IngestResult {
  channel: Channel;
  movies: NormMovie[];
  cinemas: NormCinema[];
  shows: NormShow[];
  debug?: Record<string, unknown>;
}

export const CITY = "delhi-ncr";

export function titleFromSlug(slug: string): string {
  return slug
    .replace(/-(delhi-ncr|ncr|delhi|gurgaon|gurugram|noida|ghaziabad|faridabad)$/i, "")
    .split("-")
    .map((w) => (/^\d/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

export function movieKey(title: string, language?: string | null): string {
  return slugify(title) + (language ? `-${slugify(language)}` : "");
}

export function detectChain(name: string): string {
  const n = name.toLowerCase();
  if (/pvr|inox/.test(n)) return "PVR_INOX";
  if (/cinepolis/.test(n)) return "CINEPOLIS";
  if (/wave/.test(n)) return "WAVE";
  if (/movietime/.test(n)) return "MOVIETIME";
  if (/carnival|miraj/.test(n)) return "CARNIVAL";
  if (/fun ?cinemas/.test(n)) return "FUN";
  if (/satyam/.test(n)) return "SATYAM";
  if (/delite|sapna|regal|plaza|liberty|golcha|eros|novelty|ritz|shiela/.test(n)) return "SINGLE_SCREEN";
  return "OTHER";
}

export function cinemaKey(chain: string, name: string, city = CITY): string {
  return slugify(`${chain}-${name}-${city}`).slice(0, 120);
}

export function makeShowKey(cinemaId: string, movieId: string, startsAtMs: number, format: string): string {
  return createHash("sha1").update(`${cinemaId}|${movieId}|${startsAtMs}|${format}`).digest("hex").slice(0, 24);
}
