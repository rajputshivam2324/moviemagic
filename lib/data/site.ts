// Server only: everything the pages render, as plain view types.
import { and, count, eq, gt, isNotNull } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { toProfile } from "@/lib/wallet";
import { ensureFresh, neverFetched } from "@/lib/live/refresh";
import { bookableDays, dayKeyIST, weekdayIST } from "@/lib/format";
import { brandName, CHANNEL_NAME, providerLabel, vendorName } from "@/lib/labels";
import { cleanName, perkText, termsOf } from "@/lib/engine/market";
import { isConfirmed } from "@/lib/engine/confirmed";
import { paysLater } from "@/lib/engine/solver";
import { providerKey, providerMatches } from "@/lib/engine/provider";
import { loadOffers, loadGcDeals } from "./load";
import { makePricer, type Pricer, type Quote } from "./price";
import { getInstruments } from "./instruments";
import { cityListings, showListing, type Listing } from "./shows";
import { cityOption, getCityRow, getCities, DEFAULT_CITY } from "./cities";
import { filmId } from "./films";
import { memo, forget } from "@/lib/live/context";
import { displayCinema, formatLabel, mergeCinemas } from "./cinema-names";
import type {
  CinemaShows, DealShow, FilmCard, FilmData, HomeData, InstrumentGroup, OfferCard, OffersData, ShowChip, ShowData, Wallet,
} from "./view-types";

export { getCities, getInstruments };

const slugOf = async (slug: string) => ((await getCityRow(slug)) ? slug : DEFAULT_CITY);

interface Priced extends Quote {
  l: Listing;
}

/** Cheapest seat class of a priced listing, for `qty` tickets. */
const price = (l: Listing, qty: number, pricer: Pricer): Priced => ({ l, ...pricer.quote(l, qty) });

const buildings = (listings: Listing[]) =>
  mergeCinemas([...new Map(listings.map((l) => [l.cinemaId, { id: l.cinemaId, name: l.cinemaName }])).values()]);

type Movie = Pick<typeof schema.movies.$inferSelect, "id" | "title" | "language" | "posterUrl">;
const loadMovies = () =>
  memo("movies", 60_000, async () => {
    const { id, title, language, posterUrl } = schema.movies;
    return new Map<string, Movie>((await db.select({ id, title, language, posterUrl }).from(schema.movies)).map((m) => [m.id, m]));
  });

/** The films, read again if a show names one that another process has added since. */
async function moviesFor(listings: { movieId: string }[], kept: Map<string, Movie>): Promise<Map<string, Movie>> {
  if (listings.every((l) => kept.has(l.movieId))) return kept;
  forget("movies");
  return loadMovies();
}

/** Title, language and poster of a film, led by the variant with most shows. */
function describeFilm(id: string, movies: Map<string, Movie>, counts: Map<string, number>) {
  const variants = [...movies.values()].filter((m) => filmId(m.id) === id);
  if (!variants.length) return null;
  variants.sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.id.localeCompare(b.id));
  return {
    title: variants[0].title,
    language: variants[0].language ?? variants.find((m) => m.language)?.language ?? null,
    posterUrl: variants.find((m) => m.posterUrl)?.posterUrl ?? null,
  };
}

const countBy = <T>(items: T[], key: (t: T) => string) => {
  const m = new Map<string, number>();
  for (const i of items) m.set(key(i), (m.get(key(i)) ?? 0) + 1);
  return m;
};

const groupBy = <T>(items: T[], key: (t: T) => string) => {
  const m = new Map<string, T[]>();
  for (const i of items) {
    const g = m.get(key(i));
    if (g) g.push(i);
    else m.set(key(i), [i]);
  }
  return m;
};

export async function getHome(w: Wallet, citySlug: string): Promise<HomeData> {
  const slug = await slugOf(citySlug);
  const [freshness, city, listings, known, pricer] = await Promise.all([
    ensureFresh(slug, ...bookableDays().slice(0, 2)), cityOption(slug), cityListings(slug), loadMovies(), makePricer(toProfile(w)),
  ]);
  const movies = await moviesFor(listings, known);
  const building = buildings(listings);
  const live = listings.map((l) => price(l, 2, pricer));
  const counts = countBy(live, (p) => p.l.movieId);

  const films: FilmCard[] = [];
  for (const [id, group] of groupBy(live, (p) => filmId(p.l.movieId))) {
    const meta = describeFilm(id, movies, counts);
    if (!meta) continue;
    const cheapest = group.reduce((a, b) => (b.effective < a.effective ? b : a));
    films.push({
      id,
      ...meta,
      showCount: group.length,
      cinemaCount: new Set(group.map((p) => building.get(p.l.cinemaId))).size,
      from: cheapest.effective,
      counter: cheapest.counter,
    });
  }
  films.sort((a, b) => b.showCount - a.showCount || a.title.localeCompare(b.title));

  return {
    city,
    freshness,
    films,
    deals: topDeals(live, building, movies, counts),
    dots: { counter: live.map((p) => p.counter / 2), best: live.map((p) => p.effective / 2) },
    totals: {
      shows: live.length,
      cinemas: new Set(building.values()).size,
      films: films.length,
      offers: pricer.offerCount,
    },
    updatedAt: listings.reduce((t, l) => Math.max(t, l.scrapedAt), 0),
  };
}

/** Biggest honest rupee savings: one per cinema, different films first. */
function topDeals(
  live: Priced[], building: Map<string, string>, movies: Map<string, Movie>, counts: Map<string, number>,
): DealShow[] {
  const soonest = Date.now() + 45 * 60_000;
  const ranked = live
    .filter((p) => p.l.startsAt > soonest && p.counter > p.effective)
    .sort((a, b) => b.counter - b.effective - (a.counter - a.effective) || a.effective - b.effective || a.l.startsAt - b.l.startsAt);
  const chosen: Priced[] = [];
  const cinemas = new Set<string>();
  const films = new Set<string>();
  // each film's best first, then the next best elsewhere; `ranked` is by rupees saved
  for (const newFilmOnly of [true, false]) {
    for (const p of ranked) {
      if (chosen.length === 8) break;
      const at = building.get(p.l.cinemaId)!;
      const film = filmId(p.l.movieId);
      if (cinemas.has(at) || (newFilmOnly && films.has(film))) continue;
      chosen.push(p);
      cinemas.add(at);
      films.add(film);
    }
  }
  return chosen.map((p) => {
    const id = filmId(p.l.movieId);
    const meta = describeFilm(id, movies, counts);
    return {
      showId: p.l.showId,
      filmId: id,
      film: meta?.title ?? "",
      posterUrl: meta?.posterUrl ?? null,
      cinema: displayCinema(p.l.cinemaName),
      startsAt: p.l.startsAt,
      channel: p.channel,
      estimated: p.estimated,
      counter: p.counter,
      effective: p.effective,
      how: p.how,
    };
  });
}

const dayLabel = (day: string, i: number) =>
  i === 0 ? "Today" : i === 1 ? "Tomorrow"
    : new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", timeZone: "Asia/Kolkata" }).format(Date.parse(`${day}T12:00:00+05:30`));

export async function getFilm(
  id: string,
  opts: { day?: string; qty: number; city: string },
  w: Wallet,
): Promise<FilmData | null> {
  const canonical = filmId(id);
  const variantsIn = (movies: Map<string, Movie>) => [...movies.keys()].filter((m) => filmId(m) === canonical);
  let [slug, movies] = await Promise.all([slugOf(opts.city), loadMovies()]);
  let ids = variantsIn(movies);
  if (!ids.length) {
    forget("movies"); // perhaps added by another process a moment ago
    ids = variantsIn((movies = await loadMovies()));
  }
  if (!ids.length) return null;
  const qty = Math.min(8, Math.max(1, Math.trunc(opts.qty) || 1));
  const allDays = bookableDays();
  const asked = opts.day && allDays.includes(opts.day) ? opts.day : undefined;

  const [, city, listings, pricer, unseen] = await Promise.all([
    ensureFresh(slug, allDays[0], ...(asked ? [asked] : [])),
    cityOption(slug), cityListings(slug, ids, true), makePricer(toProfile(w)), neverFetched(slug, allDays),
  ]);
  const building = buildings(listings);
  const byDay = groupBy(listings, (l) => dayKeyIST(l.startsAt));

  // a day we have never looked at stays selectable (count 0): picking it fetches it
  const unfetched = new Set(allDays.filter((day) => !byDay.has(day) && unseen.has(day)));
  const days = allDays
    .map((key, i) => ({ key, label: dayLabel(key, i), count: byDay.get(key)?.length ?? 0 }))
    .filter((d) => d.count > 0 || unfetched.has(d.key) || d.key === asked);
  const activeDay = asked ?? days.find((d) => d.count > 0)?.key ?? days[0]?.key ?? null;
  const freshness = activeDay ? await ensureFresh(slug, activeDay) : await ensureFresh(slug, allDays[0]);

  // only the day on screen needs pricing
  const today = (activeDay ? (byDay.get(activeDay) ?? []) : []).map((l) =>
    // a show nobody has priced is still listed, with no price and no saving
    l.classes.length ? price(l, qty, pricer) : { l, counter: null, effective: null, payNow: null, channel: "District", estimated: false, how: "" },
  );
  const counts = countBy(listings, (l) => l.movieId);
  const nameOf = new Map(listings.map((l) => [l.cinemaId, { name: l.cinemaName, chain: l.chain }]));
  const cinemas: CinemaShows[] = [...groupBy(today, (p) => building.get(p.l.cinemaId)!)].map(([cinemaId, group]) => {
    const priced = group.filter((p): p is Priced => p.counter !== null);
    const best = priced.length ? priced.reduce((a, b) => (b.counter - b.effective > a.counter - a.effective ? b : a)) : null;
    const shows: ShowChip[] = group
      .sort((a, b) => a.l.startsAt - b.l.startsAt)
      .map((p) => ({
        showId: p.l.showId,
        startsAt: p.l.startsAt,
        format: formatLabel(p.l.format),
        channel: p.channel,
        estimated: p.estimated,
        counter: p.counter,
        effective: p.effective,
        payNow: p.payNow,
      }));
    return {
      cinemaId,
      name: displayCinema(nameOf.get(cinemaId)!.name),
      chain: nameOf.get(cinemaId)!.chain,
      from: best ? Math.min(...priced.map((p) => p.effective)) : null,
      saves: best ? best.counter - best.effective : 0,
      how: best?.how ?? "",
      shows,
    };
  });
  // cheapest first, cinemas without a price last
  cinemas.sort((a, b) => (a.from ?? Infinity) - (b.from ?? Infinity) || a.name.localeCompare(b.name));

  return {
    city,
    freshness,
    id: canonical,
    ...describeFilm(canonical, movies, counts)!,
    days,
    activeDay,
    cinemas,
    formats: [...new Set(today.map((p) => formatLabel(p.l.format)))].sort(),
    updatedAt: listings.reduce((t, l) => Math.max(t, l.scrapedAt), 0),
  };
}

export async function getShow(showId: string, w: Wallet): Promise<ShowData | null> {
  const l = typeof showId === "string" ? await showListing(showId) : null;
  if (!l) return null;
  const [freshness, city, known, pricer] = await Promise.all([
    ensureFresh(l.city, dayKeyIST(l.startsAt)), cityOption(l.city), loadMovies(), makePricer(toProfile(w)),
  ]);
  const movies = await moviesFor([l], known);
  const id = filmId(l.movieId);
  const meta = describeFilm(id, movies, new Map([[l.movieId, 1]]));
  return {
    city,
    freshness,
    showId: l.showId,
    filmId: id,
    title: meta?.title ?? "",
    posterUrl: meta?.posterUrl ?? null,
    cinema: displayCinema(l.cinemaName),
    startsAt: l.startsAt,
    format: formatLabel(l.format),
    payload: pricer.payload(l),
  };
}

const GROUP: Record<string, OfferCard["group"]> = { BANK: "bank", WALLET: "app", PROMO: "promo", MEMBERSHIP: "membership", POINTS: "points" };
export async function getOffers(w: Wallet): Promise<OffersData> {
  const [offers, gc, groups] = await Promise.all([loadOffers(), loadGcDeals(), getInstruments()]);
  const instruments = new Map(groups.flatMap((g: InstrumentGroup) => g.items).map((i) => [providerKey(i.id), i.id]));
  const cards = offers.map((o): OfferCard => {
    const held =
      o.stackGroup === "PROMO" ? true
      : o.stackGroup === "WALLET" ? w.wallets.includes(o.provider)
      : o.stackGroup === "MEMBERSHIP" ? w.memberships.includes(o.provider)
      : w.cards.some((c) => providerMatches(o.provider, c)) || w.memberships.includes(o.provider);
    return {
      id: o.id,
      name: cleanName(o.name),
      who: o.stackGroup === "PROMO" ? "Anyone" : providerLabel(o.provider),
      instrumentId: o.stackGroup === "PROMO" ? null : (instruments.get(providerKey(o.provider)) ?? null),
      group: GROUP[o.stackGroup] ?? "promo",
      perk: perkText(o),
      code: o.code,
      channels: o.channelScope.map((c) => CHANNEL_NAME[c] ?? "Booking site"),
      terms: termsOf(o),
      confirmed: isConfirmed(o),
      held,
      sourceUrl: o.sourceUrl,
      checkedAt: o.lastVerified,
    };
  });
  cards.sort((a, b) => Number(b.held) - Number(a.held) || Number(b.confirmed) - Number(a.confirmed) || a.group.localeCompare(b.group) || a.who.localeCompare(b.who));
  return {
    offers: cards,
    giftCards: gc
      .filter((d) => d.discountPct > 0 && !paysLater(d))
      .sort((a, b) => b.discountPct - a.discountPct)
      .map((d) => ({
        id: d.id,
        vendor: vendorName(d.vendor),
        brand: brandName(d.brand),
        discountPct: d.discountPct,
        worksOn: CHANNEL_NAME[d.redeemOn] ?? brandName(d.redeemOn),
        oneTime: d.usageType === "ONE_TIME",
        url: d.deepLink ?? d.sourceUrl,
        checkedAt: d.fetchedAt,
      })),
  };
}

/** For the search box in the header: names and counts only, no pricing. */
export async function getSearchFilms(citySlug: string): Promise<FilmCard[]> {
  const slug = await slugOf(citySlug);
  const { shows, cinemas } = schema;
  const [rows, movies] = await Promise.all([
    db
      .select({ movieId: shows.movieId, cinemaId: shows.cinemaId, n: count() })
      .from(shows)
      .innerJoin(cinemas, eq(cinemas.id, shows.cinemaId))
      .innerJoin(schema.channelListings, and(eq(schema.channelListings.showId, shows.id), eq(schema.channelListings.channel, "DISTRICT")))
      .where(and(eq(cinemas.city, slug), gt(shows.startsAt, Date.now()), isNotNull(schema.channelListings.basePerTicket)))
      .groupBy(shows.movieId, shows.cinemaId),
    loadMovies(),
  ]);
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.movieId, (counts.get(r.movieId) ?? 0) + Number(r.n));
  const films: FilmCard[] = [];
  for (const [id, group] of groupBy(rows, (r) => filmId(r.movieId))) {
    const meta = describeFilm(id, movies, counts);
    if (!meta) continue;
    films.push({
      id,
      ...meta,
      showCount: group.reduce((s, r) => s + Number(r.n), 0),
      cinemaCount: new Set(group.map((r) => r.cinemaId)).size,
      from: null,
      counter: null,
    });
  }
  return films.sort((a, b) => b.showCount - a.showCount || a.title.localeCompare(b.title));
}
