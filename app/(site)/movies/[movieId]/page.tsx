// One film in one city: every cinema, priced for the seats you want.
import type { Metadata } from "next";
import { cache } from "react";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFilm } from "@/lib/data/site";
import { readWallet } from "@/lib/wallet";
import { readCity } from "@/lib/city";
import { CHANNEL_LABEL, dateIST, inr, timeIST } from "@/lib/format";
import { FilmBoard } from "@/components/film/film-board";
import { FitTitle } from "@/components/film/fit-title";
import { payOn, toSort } from "@/components/film/filters";
import { packShows } from "@/components/film/payload";
import s from "@/components/film/film.module.css";

export const maxDuration = 300; // a refresh started by this page finishes after the response

type Props = {
  params: Promise<{ movieId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

// metadata and the page ask for the same thing: price it once per request
const fetchFilm = cache(async (id: string, day: string | undefined, qty: number, city: string) =>
  getFilm(id, { day, qty, city }, await readWallet()),
);

const toBudget = (v: string | undefined) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 100_000 ? n : null;
};

async function load({ params, searchParams }: Props) {
  const [{ movieId }, sp] = await Promise.all([params, searchParams]);
  const asked = one(sp.city);
  const city = asked && /^[a-z0-9-]{2,40}$/.test(asked) ? asked : await readCity();
  const day = one(sp.day);
  const n = Number(one(sp.qty));
  const qty = Number.isInteger(n) && n >= 1 && n <= 8 ? n : 2;
  const film = await fetchFilm(movieId, day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined, qty, city);
  return { film, qty, sort: toSort(one(sp.sort)), format: (one(sp.format) ?? "").slice(0, 40), all: one(sp.all) === "1", budget: toBudget(one(sp.budget)) };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { film } = await load(props);
  if (!film) return { title: "Film not found" };
  return {
    title: `${film.title} tickets in ${film.city.name}`,
    description: `Compare ${film.title} ticket prices across cinemas in ${film.city.name}, with gift card and card offer savings worked out.`,
  };
}

export default async function FilmPage(props: Props) {
  const { film, qty, sort, format, all, budget } = await load(props);
  if (!film) notFound();

  // what you pay on the day; cashback that arrives later is not taken off
  const priced = film.cinemas.flatMap((c) =>
    c.shows.flatMap((show) => {
      const pay = payOn(show);
      return show.counter === null || pay === null ? [] : [{ ...show, counter: show.counter, pay, cinema: c.name }];
    }),
  );
  const best = priced.reduce<(typeof priced)[number] | null>((a, b) => (!a || b.pay < a.pay ? b : a), null);
  const saved = best ? best.counter - best.pay : 0;
  const n = film.cinemas.length;

  return (
    <div data-paper="black" className="min-h-screen pb-20">
      <header className={s.band}>
        {film.posterUrl && (
          <Image src={film.posterUrl} alt="" fill sizes="128px" quality={75} className={s.backdrop} aria-hidden />
        )}
        <div className={`wrap ${s.hero}`}>
          <div className={`${s.heroTitle} md:[--wdth:112]`}>
            <FitTitle text={film.title} max={300} tall={0.21} />
          </div>
          <div className={s.poster}>
            {film.posterUrl ? (
              <Image src={film.posterUrl} alt={`${film.title} poster`} width={400} height={600} priority sizes="(min-width: 48rem) 19rem, 7rem" />
            ) : (
              <span className={`${s.noPoster} type-title`}>{film.title}</span>
            )}
          </div>
          <p className={s.meta}>
            {film.language ? `${film.language}. ` : ""}
            {n > 0
              ? `${n} ${n === 1 ? "cinema" : "cinemas"} in ${film.city.name}${film.activeDay ? ` on ${dateIST(Date.parse(`${film.activeDay}T12:00:00+05:30`))}` : ""}.`
              : `${film.city.name}.`}
          </p>
          {best && (
            <div className={s.deal}>
              <Link href={`/shows/${best.showId}?qty=${qty}${budget ? `&budget=${budget}` : ""}`} prefetch={false} className={s.cheapest}>
                <span className={`type-price ${s.dealPrice}`}>{inr(best.pay)}</span>
                <span className={s.dealText}>
                  <span>
                    Cheapest for {qty} {qty === 1 ? "seat" : "seats"}
                    {best.estimated ? ", estimated" : ""}: {best.cinema}, {timeIST(best.startsAt)}
                  </span>
                  {saved > 0 ? (
                    <span className={s.dealSaving}>
                      Save {inr(saved)} on {inr(best.counter)}
                    </span>
                  ) : (
                    <span className={s.dealSub}>Full price on {CHANNEL_LABEL[best.channel] ?? best.channel}</span>
                  )}
                </span>
              </Link>
            </div>
          )}
        </div>
      </header>

      <div className="wrap grid grid-cols-[minmax(0,1fr)] pt-5">
        <FilmBoard
          film={{
            id: film.id,
            title: film.title,
            city: film.city,
            freshness: film.freshness,
            days: film.days,
            activeDay: film.activeDay,
            formats: film.formats,
          }}
          packed={packShows(film.cinemas)}
          all={all}
          qty={qty}
          initialSort={sort}
          initialFormat={format}
          initialBudget={budget}
        />
      </div>
    </div>
  );
}
