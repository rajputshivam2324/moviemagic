// One show: what you would pay at the counter, what comes off, and how.
import type { Metadata } from "next";
import { cache } from "react";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getShow } from "@/lib/data/site";
import { readWallet } from "@/lib/wallet";
import { dateIST, dayKeyIST, formatTag, timeIST } from "@/lib/format";
import { FitTitle } from "@/components/film/fit-title";
import { ShowBoard } from "@/components/show/show-board";
import { FreshnessLine } from "@/components/show/freshness";

export const maxDuration = 300; // a refresh started by this page finishes after the response

type Props = {
  params: Promise<{ showId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const HOUR = 3_600_000;

// metadata and the page ask for the same thing: price it once per request
const fetchShow = cache(async (showId: string) => {
  const wallet = await readWallet();
  const show = /^[\w-]{1,80}$/.test(showId) ? await getShow(showId, wallet) : null;
  return { show, wallet };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { show } = await fetchShow((await params).showId);
  if (!show) return { title: "Show not found" };
  return {
    title: `${show.title} at ${show.cinema}, ${dateIST(show.startsAt)} ${timeIST(show.startsAt)}`,
    description: `Free seats, discounts and the cheapest way we found to book ${show.title} at ${show.cinema}, ${show.city.name}.`,
  };
}

export default async function ShowPage({ params, searchParams }: Props) {
  const [{ showId }, sp] = await Promise.all([params, searchParams]);
  const { show, wallet } = await fetchShow(showId);
  if (!show) notFound();

  const n = Number(sp.qty);
  const qty = Number.isInteger(n) && n >= 1 && n <= 8 ? n : 2;
  const started = show.startsAt <= Date.now();
  const limit = Number(sp.budget);
  const budget = Number.isInteger(limit) && limit >= 1 && limit <= 100_000 ? limit : null;
  const filmHref = `/movies/${show.filmId}?city=${show.city.slug}&qty=${qty}${budget ? `&budget=${budget}` : ""}`;
  const format = formatTag(show.format);

  const header = (
    <header className="grid justify-items-start gap-2">
      <Link href={filmHref} className="inline-flex min-h-11 items-center gap-2 font-bold underline underline-offset-4">
        <ArrowLeft aria-hidden className="size-4" />
        All shows in {show.city.name}
      </Link>
      <div className="flex w-full items-start gap-4 sm:gap-6">
        {show.posterUrl && (
          <Image
            src={show.posterUrl}
            alt=""
            width={240}
            height={360}
            priority
            sizes="(min-width: 40rem) 5rem, 3.5rem"
            className="mt-1 w-14 shrink-0 rounded-sm object-cover sm:w-20"
          />
        )}
        <div className="min-w-0 flex-1">
          <FitTitle text={show.title} max={56} />
          <p className="mt-2 text-base leading-snug font-bold sm:text-lg">
            {dateIST(show.startsAt)}, {timeIST(show.startsAt)}
            {format ? `, ${format}` : ""}
          </p>
          <p className="text-[0.9375rem] leading-snug font-semibold">
            {show.cinema}, {show.city.name}
          </p>
        </div>
      </div>
      {!started && (
        <FreshnessLine freshness={show.freshness} city={show.city.slug} film={show.filmId} day={dayKeyIST(show.startsAt)} warnAfter={HOUR} hasData />
      )}
    </header>
  );

  return (
    <div data-paper="black" className="min-h-screen pt-4 pb-52 lg:pb-20">
      <div className="wrap grid grid-cols-[minmax(0,1fr)] gap-6 lg:max-w-[88rem] lg:mx-auto">
        {started ? (
          <>
          {header}
          <div className="grid max-w-xl justify-items-start gap-4 rounded-lg bg-raised p-8">
            <h2 className="type-title text-4xl">This show has already started</h2>
            <p>Booking has closed for it. The next shows of this film are one tap away.</p>
            <Link href={filmHref} className="inline-flex min-h-12 items-center rounded-md bg-ink px-5 font-bold text-on-ink">
              See the next shows
            </Link>
          </div>
          </>
        ) : (
          <>
            <ShowBoard
              key={show.showId}
              payload={show.payload}
              showId={show.showId}
              initialQty={qty}
              budget={budget}
              film={show.title}
              cinema={show.cinema}
              when={`${dateIST(show.startsAt)}, ${timeIST(show.startsAt)}`}
              header={header}
            />
            <p className="max-w-prose text-[0.9375rem] leading-snug">
              Prices, seats and offers come from public listings and can change. The site you book on decides the final total, so check it
              before you pay.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
