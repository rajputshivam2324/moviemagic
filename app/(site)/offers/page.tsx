// Every gift card discount and movie offer we know of, and which ones you can use.
import type { Metadata } from "next";
import { getOffers } from "@/lib/data/site";
import { readWallet } from "@/lib/wallet";
import { OffersBoard } from "@/components/offers/offers-board";

export const dynamic = "force-dynamic"; // reads the database

export const metadata: Metadata = {
  title: "Movie offers and gift card discounts",
  description: "Discounted cinema gift cards, bank card offers and promo codes for movie tickets, with terms, sources and the date each was checked.",
};

export default async function OffersPage() {
  const data = await getOffers(await readWallet());
  const top = data.giftCards[0];
  return (
    <div data-paper="black" className="min-h-screen pt-4 pb-20">
      <div className="wrap grid grid-cols-[minmax(0,1fr)] gap-8">
        <header className="grid items-end gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:gap-12">
          <h1 className="type-title text-[clamp(2.75rem,6vw,5rem)]">Pay less per seat</h1>
          <p className="max-w-xl text-xl leading-snug font-semibold">
            {data.offers.length} offers and {data.giftCards.length} gift card discounts for movie tickets
            {top ? `, up to ${Number(top.discountPct.toFixed(1))}% off a gift card` : ""}. Each shows where it came from and when we last checked it.
          </p>
        </header>
        {data.offers.length || data.giftCards.length ? (
          <OffersBoard data={data} />
        ) : (
          <p className="rounded-lg bg-raised p-8 text-lg font-bold">We have no current offers. Check back after the next update.</p>
        )}
      </div>
    </div>
  );
}
