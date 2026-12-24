// Every discount on the chosen place, judged on the seats picked. Tapping one
// puts it on the ticket, including ones the visitor's cards cannot use yet.
import { inr } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CopyCode } from "@/components/offers/copy-code";
import type { OfferLine } from "@/lib/data/flow-types";
import { doubt, giftCards, holder, tidy } from "./breakdown";
import s from "./show.module.css";

const GROUPS = [
  { access: "anyone", title: "Anyone can use" },
  { access: "yours", title: "With your cards" },
  { access: "needs", title: "With other cards" },
] as const;

export function Discounts({
  offers,
  place,
  onTicket,
  onChoose,
}: {
  offers: OfferLine[];
  /** "PVR" */
  place: string;
  /** is this the discount the ticket is showing? */
  onTicket: (o: OfferLine) => boolean;
  onChoose: (id: string) => void;
}) {
  const row = (o: OfferLine) => {
    const active = o.works && onTicket(o);
    const main = (
      <>
        <span className={s.offerText}>
          <b>{o.type === "gift-card" ? `Gift card, ${o.perk}` : o.perk}</b>
          <small>{o.gc ? `Buy ${giftCards(o.gc)} on ${o.gc.vendor} for ${inr(o.gc.cost)}` : tidy(o.name)}</small>
          {o.access === "needs" && <span className={s.needs}>Needs {holder(o.who)}</span>}
          {!o.leads && <small>{doubt(o, place)}</small>}
        </span>
        <span className={s.offerSave}>
          {o.works ? (
            <>
              {o.cashback && o.stack ? (
                <>
                  <strong>Pay {inr(o.stack.outNow)} today</strong>
                  <small>{inr(o.saves)} comes back later</small>
                </>
              ) : (
                <strong>Save {inr(o.saves)}</strong>
              )}
              <em>{active ? "On your ticket" : o.access === "needs" || !o.leads ? "Preview" : "Use this"}</em>
            </>
          ) : (
            <small>{o.whyNot}</small>
          )}
        </span>
      </>
    );
    return (
      <li key={o.id} className={cn(s.offer, active && s.offerOn, !o.leads && s.reported)}>
        {o.works ? (
          <button type="button" aria-pressed={active} onClick={() => onChoose(o.id)} className={s.offerMain}>
            {main}
          </button>
        ) : (
          <div className={s.offerMain}>{main}</div>
        )}
        <div className={s.offerMore}>
          {o.code && o.works && <CopyCode code={o.code} />}
          {o.access === "needs" && (
            <a href="/wallet" className={s.terms}>
              I have it, add to my wallet
            </a>
          )}
          {(o.terms.length > 0 || o.sourceUrl) && (
            <details>
              <summary className={s.terms}>
                Terms<span className="sr-only"> for {o.name}</span>
              </summary>
              <ul className={s.notes}>
                {o.terms.map((t) => (
                  <li key={t}>{tidy(t)}</li>
                ))}
              </ul>
              {o.sourceUrl && (
                <a href={o.sourceUrl} target="_blank" rel="noopener" className={s.terms}>
                  {o.type === "gift-card" ? "Where to buy it" : "Where we read this"}
                </a>
              )}
            </details>
          )}
        </div>
      </li>
    );
  };

  return (
    <section aria-labelledby="discounts-title">
      <h2 id="discounts-title" className="type-title text-[2.25rem]">
        Every discount on {place}
      </h2>
      {!offers.length && <p className="mt-2 font-semibold">We know of no discount on {place} for this cinema.</p>}
      {GROUPS.map((g) => {
        // what we would not suggest comes after what we would
        const all = offers.filter((o) => o.access === g.access).sort((a, b) => Number(b.leads) - Number(a.leads));
        if (!all.length) return null;
        const working = all.filter((o) => o.works);
        // cards the visitor does not hold: the three best, the rest on request
        const works = g.access === "needs" ? working.filter((o, i) => i < 3 || onTicket(o)) : working;
        const more = working.filter((o) => !works.includes(o));
        const rest = all.filter((o) => !o.works);
        return (
          <div key={g.access} className={s.group}>
            <h3>{g.title}</h3>
            {works.length > 0 && <ul>{works.map(row)}</ul>}
            {more.length > 0 && (
              <details className={s.rest}>
                <summary>
                  {more.length} more {more.length === 1 ? "card saves" : "cards save"} on these seats
                </summary>
                <ul>{more.map(row)}</ul>
              </details>
            )}
            {rest.length > 0 && (
              <details className={s.rest}>
                <summary>
                  {rest.length} {rest.length === 1 ? "does" : "do"} not apply to these seats
                </summary>
                <ul>{rest.map(row)}</ul>
              </details>
            )}
          </div>
        );
      })}
    </section>
  );
}
