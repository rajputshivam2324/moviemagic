import type { SeatMapResult } from "../lib/data/view-types";
import { pgTable, text, integer, bigint, doublePrecision, json, jsonb, uniqueIndex, index } from "drizzle-orm/pg-core";

/** A unix time in milliseconds: too big for a Postgres integer. */
const ms = (name: string) => bigint(name, { mode: "number" });

// ---------- catalog ----------

export const movies = pgTable("movies", {
  id: text("id").primaryKey(), // normalized title key e.g. "ramayana-hindi"
  title: text("title").notNull(),
  language: text("language"),
  posterUrl: text("poster_url"),
  updatedAt: ms("updated_at").notNull(),
});

export const cinemas = pgTable("cinemas", {
  id: text("id").primaryKey(), // slug of chain+name+city
  name: text("name").notNull(),
  chain: text("chain").notNull(), // PVR_INOX | INOX | CINEPOLIS | WAVE | MOVIETIME | CARNIVAL | OTHER
  city: text("city").notNull().default("delhi-ncr"), // cities.slug
  address: text("address"),
  updatedAt: ms("updated_at").notNull(),
}, (t) => ({ cinemas_city_idx: index("cinemas_city_idx").on(t.city) }));

export const shows = pgTable(
  "shows",
  {
    id: text("id").primaryKey(), // hash(cinemaId|movieId|startsAt|format)
    movieId: text("movie_id").notNull(),
    cinemaId: text("cinema_id").notNull(),
    startsAt: ms("starts_at").notNull(), // unix ms
    format: text("format").notNull().default("2D"),
    language: text("language"),
    // json, not jsonb, for the two seat price lists: it keeps the source's order among equal prices
    seatClasses: json("seat_classes").$type<Record<string, number>>(), // class → base ₹
    updatedAt: ms("updated_at").notNull(),
  },
  (t) => ({
    shows_lookup_idx: index("shows_lookup_idx").on(t.cinemaId, t.movieId, t.startsAt),
    shows_starts_idx: index("shows_starts_idx").on(t.startsAt),
    shows_movie_idx: index("shows_movie_idx").on(t.movieId, t.startsAt),
  }),
);

// ---------- channel listings (the price matrix) ----------

export const channelListings = pgTable(
  "channel_listings",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    showId: text("show_id").notNull(),
    channel: text("channel").notNull(), // BMS|DISTRICT|PVR_DIRECT|MAGICPIN|AMAZON_PAY|CHAIN_SITE|BOX_OFFICE
    basePerTicket: integer("base_per_ticket"),
    feePerTicket: integer("fee_per_ticket"), // convenience fee, pre-GST
    deepLink: text("deep_link"),
    raw: json("raw"),
    scrapedAt: ms("scraped_at").notNull(),
  },
  (t) => ({ listing_show_channel_uq: uniqueIndex("listing_show_channel_uq").on(t.showId, t.channel) }),
);

// ---------- offers (layer 2..9) ----------

export const offers = pgTable("offers", {
  id: text("id").primaryKey(), // slug
  name: text("name").notNull(),
  provider: text("provider").notNull(), // e.g. "ICICI|Sapphiro", "TIMES_PRIME", "AMAZON_PAY"
  kind: text("kind").notNull(), // BOGO|FLAT|PERCENT|CASHBACK|FEE_WAIVER|POINTS|GC_DISCOUNT
  value: integer("value").notNull(), // ₹ (BOGO/FLAT/CASHBACK) or % (PERCENT)
  cap: integer("cap"),
  capUnit: text("cap_unit").notNull().default("TXN"), // TXN = per booking, TICKET = per seat
  mov: integer("mov"), // minimum ticket subtotal (pre-fee) for the offer to fire
  maxDiscountedTickets: integer("max_discounted_tickets"), // BOGO: seats eligible for the free-ticket math
  minTickets: integer("min_tickets").default(1),
  maxUsesPerMonth: integer("max_uses_per_month").default(1),
  spendGate: integer("spend_gate"), // ₹ spend required in window; null = none
  daysOfWeek: jsonb("days_of_week").$type<number[]>(), // 0=Sun..6=Sat, null=all
  channelScope: jsonb("channel_scope").$type<string[]>().notNull(),
  code: text("code"),
  stackGroup: text("stack_group").notNull().default("BANK"), // BANK|WALLET|PROMO|POINTS|MEMBERSHIP
  excludes: jsonb("excludes").$type<string[]>(), // stack groups this cannot combine with
  notes: text("notes"),
  tncUrl: text("tnc_url"),
  sourceUrl: text("source_url"),
  confidence: integer("confidence").notNull().default(70), // 0-100
  validTill: ms("valid_till"), // unix ms
  status: text("status").notNull().default("ACTIVE"), // ACTIVE|STALE|DEAD
  lastVerified: ms("last_verified"),
});

// ---------- gift card deals (layer 3) ----------

export const gcDeals = pgTable("gc_deals", {
  id: text("id").primaryKey(), // vendor|brand
  vendor: text("vendor").notNull(), // WOOHOO|HUBBLE|GYFTR|AMAZON|CRED|MAGICPIN|ZINGOY|DEALZY|16ARENA
  brand: text("brand").notNull(), // PVR|BMS|CINEPOLIS|INOX|MOVIETIME|...
  discountPct: doublePrecision("discount_pct").notNull(), // sellers quote halves ("17.5% off")
  denominations: jsonb("denominations").$type<number[]>(), // fixed denoms; empty + customAmount → any
  customAmount: integer("custom_amount").notNull().default(0), // 1 = arbitrary value allowed
  usageType: text("usage_type").notNull().default("MULTI"), // ONE_TIME|MULTI
  maxPerTxn: integer("max_per_txn"), // max vouchers redeemable in one booking; null = not stated
  minAmount: integer("min_amount"), // smallest / largest value of one any-amount card; null = not stated
  maxAmount: integer("max_amount"),
  paymentModes: jsonb("payment_modes").$type<string[]>(), // UPI|CARD|WALLET|NETBANKING
  redeemOn: text("redeem_on").notNull(), // channel the GC pays on: PVR_DIRECT|BMS|CINEPOLIS...
  stackingNote: text("stacking_note"), // e.g. "cannot club with APP100"
  // discount by how you pay the seller, each with its checkout code; discountPct is the first
  tiers: jsonb("tiers").$type<{ method: string; pct: number; code: string }[]>(),
  deepLink: text("deep_link"),
  sourceUrl: text("source_url"),
  fetchedAt: ms("fetched_at").notNull(),
  confidence: integer("confidence").notNull().default(80),
});

// ---------- users / auth (schema ready; Auth.js wiring next phase) ----------

export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    phone: text("phone"),
    email: text("email"),
    role: text("role").notNull().default("USER"), // USER|ADMIN
    cards: jsonb("cards").$type<string[]>(), // offer provider labels, NEVER card numbers
    memberships: jsonb("memberships").$type<string[]>(),
    createdAt: ms("created_at").notNull(),
  },
  (t) => ({ users_phone_uq: uniqueIndex("users_phone_uq").on(t.phone), users_email_uq: uniqueIndex("users_email_uq").on(t.email) }),
);

// crowd-sourced checkout totals (layer-1 fee truth)
export const priceReports = pgTable("price_reports", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  showId: text("show_id").notNull(),
  channel: text("channel").notNull(),
  userId: text("user_id"),
  reportedTotal: integer("reported_total").notNull(), // full checkout total ₹
  seatCount: integer("seat_count").notNull().default(1),
  status: text("status").notNull().default("PENDING"), // PENDING|APPROVED|REJECTED
  createdAt: ms("created_at").notNull(),
});

// affiliate-ready click funnel
export const clicks = pgTable("clicks", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  showId: text("show_id"),
  channel: text("channel").notNull(),
  userId: text("user_id"),
  createdAt: ms("created_at").notNull(),
});

// ---------- live fetch: cities, cache bookkeeping, cron ----------

export const cities = pgTable("cities", {
  slug: text("slug").primaryKey(),
  name: text("name").notNull(),
  lat: doublePrecision("lat"), // null until looked up (District-only cities)
  lng: doublePrecision("lng"),
  pvrNames: jsonb("pvr_names").$type<string[]>(), // PVR's own city names; null = no PVR there
  districtKey: text("district_key"), // null = District has no page for it
  cinemaCount: integer("cinema_count").notNull().default(0),
  popular: integer("popular").notNull().default(0),
  updatedAt: ms("updated_at").notNull(),
});

// one row per source/city/day: the lock that stops double fetches, and how old the data is
export const fetchState = pgTable("fetch_state", {
  key: text("key").primaryKey(), // "pvr:mumbai:2026-12-23"
  lockedUntil: ms("locked_until").notNull().default(0),
  owner: text("owner"),
  showsAt: ms("shows_at"), // showtimes last written
  okAt: ms("ok_at"), // last complete success
  failedAt: ms("failed_at"),
  failures: integer("failures").notNull().default(0),
  lastError: text("last_error"),
});

// requests made to a source in one clock hour
export const requestBudget = pgTable("request_budget", {
  key: text("key").primaryKey(), // "pvr:<hours since 1970>"
  used: integer("used").notNull().default(0),
});

// a District seat map, kept until the show starts. A process that may ask District
// does so again after expiresAt; the hosted site shows it for an hour from fetchedAt
export const seatMaps = pgTable("seat_maps", {
  showId: text("show_id").primaryKey(),
  result: jsonb("result").$type<SeatMapResult>().notNull(),
  fetchedAt: ms("fetched_at").notNull().default(0), // when District last answered; 0 = no known time
  expiresAt: ms("expires_at").notNull(),
});

export const jobRuns = pgTable("job_runs", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  job: text("job").notNull(),
  startedAt: ms("started_at").notNull(),
  finishedAt: ms("finished_at"),
  ok: integer("ok"), // -1 running, 0 failed, 1 done
  summary: text("summary"),
});
