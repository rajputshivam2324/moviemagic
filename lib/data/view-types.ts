// The contract between the data layer and the UI. Plain serialisable types,
// safe to import from client components. No db imports.
import type { FlowPayload } from "./flow-types";

/** What the visitor tells us they hold. Product labels only, never card numbers. */
export interface Wallet {
  cards: string[]; // offer provider labels, e.g. "ICICI|Rubyx", "HDFC|*"
  memberships: string[];
  wallets: string[]; // "AMAZON_PAY", "PAYTM_UPI", "CRED_UPI"…
  spendGateMet: boolean;
  /** offer id → redemptions logged in `month` (IST, yyyy-mm); resets when the month changes */
  uses: { month: string; counts: Record<string, number> };
}

export interface Instrument {
  id: string; // the value stored in Wallet
  label: string; // "Rubyx", "Any HDFC card", "Amazon Pay"
  offerCount: number;
  bestPerk: string; // "Buy 1 get 1, up to ₹300"
}
export interface InstrumentGroup {
  name: string; // "ICICI Bank", "Payment apps", "Memberships"
  kind: "cards" | "wallets" | "memberships";
  items: Instrument[];
}

export interface CityOption {
  slug: string; // "delhi-ncr", "mumbai"
  name: string; // "Delhi NCR"
  cinemaCount: number;
  popular: boolean;
}

/** fresh = checked recently · refreshing = usable data shown while a live fetch runs
 *  · loading = first visit to this city, nothing cached yet · failed = the source did not answer
 *  · old = this host only reads, and what it has is over 3 hours old or missing */
export interface Freshness {
  state: "fresh" | "refreshing" | "loading" | "failed" | "old";
  checkedAt: number | null; // unix ms
}

export interface FilmCard {
  id: string;
  title: string;
  language: string | null;
  posterUrl: string | null;
  showCount: number;
  cinemaCount: number;
  /** cheapest honest price for 2, with this visitor's wallet */
  from: number | null;
  counter: number | null;
}

export interface DealShow {
  showId: string;
  filmId: string;
  film: string;
  posterUrl: string | null;
  cinema: string;
  startsAt: number;
  channel: string;
  counter: number; // for 2 tickets
  effective: number;
  how: string; // "Woohoo PVR gift card at 21% off"
  estimated: boolean; // the seat price was not seen on `channel` itself
}

/** One dot per live show, compact so ~4,000 travel cheaply. */
export interface PriceDots {
  /** counter price per ticket incl. fees, ₹ */
  counter: number[];
  /** best honest price per ticket, ₹, same order */
  best: number[];
}

export interface HomeData {
  city: CityOption;
  freshness: Freshness;
  films: FilmCard[];
  deals: DealShow[]; // biggest honest rupee savings, distinct cinemas
  dots: PriceDots;
  totals: { shows: number; cinemas: number; films: number; offers: number };
  updatedAt: number; // latest scrape, unix ms
}

export interface ShowChip {
  showId: string;
  startsAt: number;
  format: string | null;
  channel: string;
  /** for `qty` tickets, cheapest class; null = we have no price for this show yet */
  counter: number | null;
  effective: number | null;
  estimated: boolean; // the seat price was not seen on `channel` itself
  payNow?: number | null; // more than `effective` when part of the saving is cashback
}
export interface CinemaShows {
  cinemaId: string;
  name: string;
  chain: string;
  from: number | null; // null when none of its shows has a price
  saves: number; // best rupee saving among its shows
  how: string;
  shows: ShowChip[]; // by time
}
export interface FilmData {
  city: CityOption;
  freshness: Freshness;
  id: string;
  title: string;
  language: string | null;
  posterUrl: string | null;
  days: { key: string; label: string; count: number }[];
  activeDay: string | null;
  cinemas: CinemaShows[]; // cheapest first
  formats: string[];
  updatedAt: number;
}

export interface ShowData {
  city: CityOption;
  freshness: Freshness;
  showId: string;
  filmId: string;
  title: string;
  posterUrl: string | null;
  cinema: string;
  startsAt: number;
  format: string | null;
  payload: FlowPayload;
}

// ---------- seat map: GET /api/seats/<showId> (never cached by the browser) ----------

export interface Seat {
  col: number; // grid column, from 1; gaps are aisles
  label: string; // "7"
  free: boolean;
}
export interface SeatArea {
  name: string; // "Prime Rows"
  price: number; // base ₹ a seat, before fees
  free: number;
  total: number;
  rows: { label: string; seats: Seat[] }[];
}
export interface SeatMap {
  checkedAt: number; // unix ms
  cols: number; // widest grid column in any row
  areas: SeatArea[]; // back row first; the screen is after the last row
}
export type SeatMapResult =
  | { state: "ok"; map: SeatMap; saved?: boolean } // saved: collected earlier, not read for this visitor
  | { state: "unavailable"; reason: "not-offered" | "busy" | "started" | "free-seating" | "no-copy" };

export interface OfferCard {
  id: string;
  name: string;
  who: string; // "ICICI Rubyx", "Anyone", "Paytm UPI"
  instrumentId: string | null;
  group: "bank" | "app" | "promo" | "membership" | "points";
  perk: string; // "25% off, up to ₹150"
  code: string | null;
  channels: string[]; // labels
  terms: string[]; // short human facts: "Min ₹399", "2+ tickets", "Once a month"
  held: boolean;
  sourceUrl: string | null;
  checkedAt: number | null;
  confirmed?: boolean; // false = only reported by a coupon site or news
}
export interface GiftCardDeal {
  id: string;
  vendor: string;
  brand: string;
  discountPct: number;
  worksOn: string;
  oneTime: boolean;
  url: string | null;
  checkedAt: number;
}
export interface OffersData {
  offers: OfferCard[];
  giftCards: GiftCardDeal[]; // best first, fresh only
}
