import Link from "next/link";
import { CHANNEL_LABEL, dateIST, inr, timeIST } from "@/lib/format";
import { Rupees } from "@/components/motion/number";
import type { CityOption, DealShow } from "@/lib/data/view-types";
import { TearTicket } from "./tear-ticket";
import "./sections.css";

/** each film's best deal first, then the rest, biggest saving first */
function byFilm(deals: DealShow[]) {
  const seen = new Set<string>();
  const first: DealShow[] = [];
  const rest: DealShow[] = [];
  for (const d of deals) {
    (seen.has(d.filmId) ? rest : first).push(d);
    seen.add(d.filmId);
  }
  return [...first, ...rest];
}

export function Deals({ deals, city }: { deals: DealShow[]; city: CityOption }) {
  return (
    <section data-paper="black" className="deals wrap" aria-labelledby="deals-title">
      <div className="deals-head">
        <h2 id="deals-title" className="type-poster deals-title">
          Cheapest routes
        </h2>
        <p className="deals-lede">
          {deals.length
            ? `The biggest real savings on two seats in ${city.name} right now, and the way to get each one.`
            : `No offer beats the full price in ${city.name} right now. Add the cards you hold and check again.`}
        </p>
        {!deals.length && (
          <Link href="/wallet" className="stub-button">
            Add my cards
          </Link>
        )}
      </div>
      {deals.length > 0 && (
        <ul className="deals-list">
          {byFilm(deals).slice(0, 7).map((d, i) => (
            <li key={d.showId} className={i === 0 ? "deals-first" : undefined}>
              <Deal deal={d} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Deal({ deal }: { deal: DealShow }) {
  return (
    <TearTicket
      href={`/shows/${deal.showId}`}
      main={
        <>
          <span className="type-title deal-film">{deal.film}</span>
          <span className="deal-where">
            {deal.cinema}
            <br />
            {dateIST(deal.startsAt)}, {timeIST(deal.startsAt)} on {CHANNEL_LABEL[deal.channel] ?? deal.channel}
          </span>
          <span className="deal-how">{deal.how}</span>
        </>
      }
      stub={
        <>
          <span className="deal-save">
            <span>Save</span>
            <Rupees value={deal.counter - deal.effective} className="type-price" />
          </span>
          <span className="deal-pay">
            2 seats {inr(deal.effective)}
            <s>
              <span className="sr-only">instead of </span>
              {inr(deal.counter)}
            </s>
          </span>
        </>
      }
    />
  );
}
