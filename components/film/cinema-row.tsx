import { memo, type CSSProperties } from "react";
import Link from "next/link";
import NumberFlow, { type Format } from "@number-flow/react";
import { inr, timeIST, CHANNEL_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";
import { payOn, type Row } from "./filters";
import s from "./film.module.css";

const INR: Format = { style: "currency", currency: "INR", maximumFractionDigits: 0 };

/** One cinema: its best price on the left, every showtime on the right. */
export const CinemaRow = memo(function CinemaRow({ row, qty, budget, live }: { row: Row; qty: number; budget: number | null; live: boolean }) {
  const { cinema, shows, from, counter, later, estimated } = row;
  const saved = from === null || counter === null ? 0 : counter - from;
  const mixed = shows.some((x) => x.channel !== shows[0].channel);
  const channel = (c: string) => CHANNEL_LABEL[c] ?? c;
  return (
    <li className={s.row} style={{ "--n": shows.length } as CSSProperties}>
      <div className={s.info}>
        <h3 className={s.name}>{cinema.name}</h3>
        {from !== null && (
          <p className={s.how}>
            {saved > 0 || later > 0 ? (cinema.how || "With an offer or gift card") : "Full price, no discount found"}
            {later > 0 ? `. ${inr(later)} comes back later` : ""}
          </p>
        )}
      </div>
      {from === null || counter === null ? (
        <p className={cn(s.price, s.noPrice)}>Price shown on {channel(shows[0].channel)}</p>
      ) : (
        <p className={s.price}>
          <span className={s.from}>{estimated ? "from about" : "from"}</span>
          <span className={s.amount}>{live ? <NumberFlow value={from} format={INR} locales="en-IN" /> : inr(from)}</span>
          {saved > 0 && (
            <span className={s.cut}>
              <s className={s.was}>
                <span className="sr-only">full price </span>
                {inr(counter)}
              </s>
              <span className={s.stamp}>
                <span className="sr-only">you save </span>
                <span aria-hidden>&minus;</span>
                {inr(saved)}
              </span>
            </span>
          )}
        </p>
      )}
      <ul className={s.chips}>
        {shows.map((x) => {
          const pay = payOn(x);
          return (
          <li key={x.showId}>
            <Link href={`/shows/${x.showId}?qty=${qty}${budget === null ? "" : `&budget=${budget}`}`} prefetch={false} className={cn(s.chip, x.effective === null && s.unpriced)}>
              <b>{timeIST(x.startsAt)}</b>
              {(x.format || mixed || (pay !== null && pay !== from)) && (
                <small>
                  {[x.format, mixed ? channel(x.channel) : null].filter(Boolean).join(", ")}
                  {pay !== null && pay !== from && (
                    <em>
                      {x.estimated ? "about " : ""}
                      {inr(pay)}
                    </em>
                  )}
                </small>
              )}
              {x.effective === null && <span className="sr-only">, price shown on {channel(x.channel)}</span>}
            </Link>
          </li>
          );
        })}
      </ul>
    </li>
  );
});
