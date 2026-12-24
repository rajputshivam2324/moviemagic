import type { Metadata } from "next";
import { Deals } from "@/components/home/deals";
import { DotsSection } from "@/components/home/dots-section";
import { Hero } from "@/components/home/hero";
import { NowPlaying } from "@/components/home/now-playing";
import { OfferMarquee, type Reel } from "@/components/home/offer-marquee";
import { WalletCta } from "@/components/home/wallet-cta";
import { readCity } from "@/lib/city";
import { cityOption } from "@/lib/data/cities";
import { getHome } from "@/lib/data/site";
import type { HomeData } from "@/lib/data/view-types";
import { inr } from "@/lib/format";
import { readWallet } from "@/lib/wallet";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // a refresh started by this page finishes after the response

export async function generateMetadata(): Promise<Metadata> {
  const { name } = await cityOption(await readCity());
  const title = `MovieMagic: cheaper movie tickets in ${name}`;
  const description = `Every show in ${name}, priced with gift cards, bank offers and cashbacks. Same seat, smaller price.`;
  return { title, description, openGraph: { title, description, type: "website" } };
}

/** what the marquee prints: real savings first, film prices if there are none */
function reel(data: HomeData): Reel[] {
  if (data.deals.length)
    return data.deals
      .slice(0, 8)
      .map((d) => ({ film: d.film, price: `save ${inr(d.counter - d.effective)}`, how: d.how }));
  return data.films
    .filter((f) => f.from != null)
    .slice(0, 8)
    .map((f) => ({ film: f.title, price: `2 from ${inr(f.from!)}`, how: null }));
}

export default async function Home() {
  const [wallet, slug] = await Promise.all([readWallet(), readCity()]);
  const data = await getHome(wallet, slug);
  const waiting = !data.films.length && !data.deals.length;

  return (
    <>
      {/* the hero stays put while the red ground rises over it */}
      <div>
        <Hero data={data} />
        <DotsSection dots={data.dots} cityName={data.city.name} />
      </div>
      <NowPlaying films={data.films} city={data.city} freshness={data.freshness} />
      <OfferMarquee items={reel(data)} />
      {!waiting && <Deals deals={data.deals} city={data.city} />}
      <WalletCta offers={data.totals.offers} />
    </>
  );
}
