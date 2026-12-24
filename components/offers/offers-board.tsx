"use client";

// Gift cards as a rack of tickets, offers as rows on one perforated sheet.
import { useDeferredValue, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import type { GiftCardDeal, OfferCard, OffersData } from "@/lib/data/view-types";
import { tidy } from "@/components/show/breakdown";
import { CopyCode } from "./copy-code";
import s from "./offers.module.css";

type Group = OfferCard["group"];
type Filter = "all" | "gift" | Group;
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Everything" },
  { id: "gift", label: "Gift cards" },
  { id: "bank", label: "Bank cards" },
  { id: "app", label: "Payment apps" },
  { id: "promo", label: "Promo codes" },
  { id: "membership", label: "Memberships" },
  { id: "points", label: "Points" },
];
const PAGE = 24;

const checked = (ms: number) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(ms);

export function OffersBoard({ data }: { data: OffersData }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [mine, setMine] = useState(false);
  const needle = useDeferredValue(query).trim().toLowerCase();

  const hit = (text: string) => !needle || text.toLowerCase().includes(needle);
  const offers = data.offers
    .filter(
      (o) =>
        (filter === "all" || o.group === filter) &&
        (!mine || o.held) &&
        hit(`${o.name} ${o.who} ${o.perk} ${o.code ?? ""} ${o.channels.join(" ")}`),
    )
    // what the bank has not confirmed comes after what it has
    .sort((a, b) => Number(a.confirmed === false) - Number(b.confirmed === false));
  const gifts: GiftCardDeal[] =
    filter === "all" || filter === "gift" ? data.giftCards.filter((g) => hit(`${g.vendor} ${g.brand} ${g.worksOn} gift card`)) : [];
  const present = new Set<Filter>(["all", "gift", ...data.offers.map((o) => o.group)]);
  const nothing = !offers.length && !gifts.length;
  const reset = () => {
    setQuery("");
    setFilter("all");
    setMine(false);
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-10">
      <div className={s.toolbar}>
        <label className={s.search}>
          <Search aria-hidden className="size-5 shrink-0" />
          <span className="sr-only">Search offers and gift cards</span>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a bank, cinema or code" autoComplete="off" />
        </label>
        <fieldset className={s.filters}>
          <legend className="sr-only">Show</legend>
          {FILTERS.filter((f) => present.has(f.id)).map((f) => (
            <label key={f.id}>
              <input type="radio" name="kind" className="sr-only" checked={filter === f.id} onChange={() => setFilter(f.id)} />
              <span>{f.label}</span>
            </label>
          ))}
        </fieldset>
        <label className={s.mine}>
          <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
          Only offers I can use
        </label>
        <p className="sr-only" role="status">
          {gifts.length} gift card {gifts.length === 1 ? "discount" : "discounts"} and {offers.length} {offers.length === 1 ? "offer" : "offers"} shown
        </p>
      </div>

      {nothing && (
        <div className="grid justify-items-start gap-3 rounded-lg bg-raised p-8">
          <h2 className="type-title text-3xl">{mine ? "None of your cards match" : "Nothing matches"}</h2>
          <p>{mine ? "Add the cards and apps you hold, or look through everything." : "Try a bank or cinema name, or clear the search."}</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={reset} className={s.button}>
              Show everything
            </button>
            {mine && (
              <Link href="/wallet" className={s.quiet}>
                Edit your wallet
              </Link>
            )}
          </div>
        </div>
      )}

      {gifts.length > 0 && (
        <section aria-labelledby="gift-title">
          <h2 id="gift-title" className="type-title text-[2.75rem]">
            Cheaper gift cards
          </h2>
          <p className="mb-4 max-w-2xl font-semibold">
            Anyone can buy these. Pay less than face value, then use the card for your seats. You pay the booking fee and tax separately.
          </p>
          <ul className={s.rack}>
            {gifts.map((g, i) => (
              <li key={g.id} className={cn("ticket", s.gift, i === 0 && s.lead)}>
                <p className={s.pct}>
                  <span className="type-price">{Number(g.discountPct.toFixed(1))}%</span>
                  <span>off</span>
                </p>
                <div className={s.giftBody}>
                  <h3>
                    {g.brand} on {g.vendor}
                  </h3>
                  <p>Use it on {g.worksOn}</p>
                  {g.oneTime && <p>One use. Leftover balance is lost.</p>}
                  <p className={s.checked}>Checked {checked(g.checkedAt)}</p>
                  {g.url && (
                    <a href={g.url} target="_blank" rel="noopener" className={s.quiet}>
                      Open {g.vendor}
                      <ArrowUpRight aria-hidden className="size-4" />
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {offers.length > 0 && <OfferList key={`${filter}|${mine}|${needle}`} offers={offers} />}
    </div>
  );
}

function OfferList({ offers }: { offers: OfferCard[] }) {
  const [shown, setShown] = useState(PAGE);
  const held = offers.filter((o) => o.held).length;
  return (
    <section aria-labelledby="offers-title">
      <h2 id="offers-title" className="type-title text-[2.75rem]">
        Offers and codes
      </h2>
      <p className="mb-4 font-semibold">
        {offers.length} {offers.length === 1 ? "offer" : "offers"}. {held} you can use with your{" "}
        <Link href="/wallet" className="underline underline-offset-4">
          wallet
        </Link>
        .
      </p>
      {/* every row is in the HTML; rows past the first page are only hidden */}
      <ul className={s.sheet}>
        {offers.map((o, i) => (
          <li key={o.id} data-offer className={cn(s.offer, o.confirmed === false && s.reported)} hidden={i >= shown}>
            <div className="min-w-0">
              <h3 className={s.perk}>{tidy(o.perk)}</h3>
              <p className={s.who}>
                {o.who}
                {o.channels.length > 0 && ` on ${o.channels.join(", ")}`}
              </p>
              <p className={s.name}>{tidy(o.name)}</p>
              {o.confirmed === false && !o.terms.some((t) => t.startsWith("Reported")) && <p className={s.name}>Reported, not confirmed by the bank</p>}
            </div>
            <div className="min-w-0">
              <p className={o.held ? s.yes : s.no}>{o.held ? "You can use this" : "Not in your wallet"}</p>
              {o.terms.length > 0 && <p className={s.terms}>{o.terms.map(tidy).join(". ")}</p>}
            </div>
            <div className={s.acts}>
              {o.code && <CopyCode code={o.code} />}
              {o.sourceUrl && (
                <a href={o.sourceUrl} target="_blank" rel="noopener" className={s.source}>
                  Source and terms
                  <span className="sr-only"> for {o.name}</span>
                </a>
              )}
              <p className={s.checked}>{o.checkedAt ? `Checked ${checked(o.checkedAt)}` : "Check date not recorded"}</p>
            </div>
          </li>
        ))}
      </ul>
      {/* without script there is no "show more", so show every row */}
      <noscript>
        <style>{`@layer theme { li[data-offer][hidden] { display: grid !important } } [data-more] { display: none }`}</style>
      </noscript>
      {shown < offers.length && (
        <button data-more type="button" onClick={() => setShown((n) => n + PAGE)} className={cn(s.button, "mt-4")}>
          Show {Math.min(PAGE, offers.length - shown)} more offers
        </button>
      )}
    </section>
  );
}
