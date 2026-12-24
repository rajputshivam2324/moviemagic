// The ways to book, in plain words, and the gift card trick explained once
// with the visitor's own numbers.
import { inr } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { FlowStack } from "@/lib/data/flow-types";
import { breakdown, doubt, giftCards, holder, restOf, tidy } from "./breakdown";
import { isGiftWarning, paidBy } from "./recipe";
import { sameRoute, type Route, type maybeBetter } from "./routes";
import s from "./show.module.css";

const TITLE: Record<Route["kind"], string> = {
  nocard: "No card needed",
  counter: "Pay at the cinema counter",
  mine: "With a card or app you have",
  needs: "If you have one of these cards",
  full: "Pay full price",
};

function how(r: Route): string {
  if (r.kind === "full") return `What ${r.medium.label} asks with no discount`;
  if (r.kind === "counter") return `${tidy(r.stack.summary)}. It can pay the whole bill, tax included. Full price there is ${inr(r.counter)}, as we expect no booking fee.`;
  if (r.offer)
  {
    const others = r.others?.map(holder) ?? [];
    const also = others.length ? ` Also good: ${others.join(", ")}.` : "";
    return `Best is ${holder(r.offer.who)}: ${r.offer.perk.toLowerCase()}, on ${r.medium.label}.${also}`;
  }
  return `${tidy(r.stack.summary).replace(/ \+ Any /g, ", and any ").replace(/ \+ /g, ", and ")}, on ${r.medium.label}. Full price there is ${inr(r.counter)}.`;
}

export function RouteList({
  routes,
  hasCards,
  maybe,
  onMaybe,
  onTicket,
  place,
  onPick,
}: {
  routes: Route[];
  /** the visitor told us about a card or membership */
  hasCards: boolean;
  /** a card of theirs that may save more, which we cannot promise */
  maybe: ReturnType<typeof maybeBetter>;
  onMaybe: () => void;
  onTicket: FlowStack;
  place: string;
  onPick: (r: Route) => void;
}) {
  const only = routes.length === 1;
  // say the wallet was looked at, when it changes nothing
  const idle = hasCards && !maybe && !routes.some((r) => r.kind === "mine");
  return (
    <section aria-labelledby="routes-title">
      <h2 id="routes-title" className="type-title mb-3 text-[2.25rem]">
        Ways to book these seats
      </h2>
      <ul className={s.routes}>
        {routes.map((r) => {
          const on = r.medium.label === place && sameRoute(r.stack, onTicket);
          return (
            <li key={r.kind} className={cn(s.route, on && s.routeOn)}>
              <button type="button" aria-pressed={on} onClick={() => onPick(r)}>
                <span className={s.routeText}>
                  <b>{TITLE[r.kind]}</b>
                  <span>{how(r)}</span>
                  {(r.medium.priceIsEstimate || r.medium.feeIsEstimate) && <small>{r.kind === "counter" ? "Based on one real purchase. Ask for the total first. Seats can sell out before you arrive." : `Estimate. Check the total on ${r.medium.label}.`}</small>}
                </span>
                <span className={s.routeSum}>
                  <span className={cn("type-price", s.routePrice)}>{inr(r.stack.outNow)}</span>
                  {r.counter > r.stack.outNow && <strong>Save {inr(r.counter - r.stack.outNow)}</strong>}
                  {r.stack.cashbackLater > 0 && (
                    <small>
                      pay today, {inr(r.stack.cashbackLater)} comes back later
                    </small>
                  )}
                </span>
                <em>{on ? "On your ticket" : "Show this"}</em>
              </button>
              {r.kind === "needs" && (
                <a href="/wallet" className={s.terms}>
                  Add the cards I have
                </a>
              )}
            </li>
          );
        })}
      </ul>
      {maybe && (
        <p className="mt-2 font-semibold">
          Your {holder(maybe.offer.who)} may save more on {maybe.medium.label}. {doubt(maybe.offer, maybe.medium.label)}.{" "}
          <button type="button" onClick={onMaybe} className={s.terms}>
            See that price
          </button>
        </p>
      )}
      {(only || idle) && !maybe && (
        <p className="mt-2 font-semibold">
          {idle ? (only ? "Your cards do not lower the price of these seats, and we found no other discount." : "Your cards do not beat this on these seats.") : "We found no discount for these seats."}
        </p>
      )}
    </section>
  );
}

export function GiftTrick({
  stack,
  counter,
  place,
  checkFirst,
  seatsTotal,
}: {
  stack: FlowStack;
  counter: number;
  place: string;
  checkFirst: boolean;
  /** the seats alone, without booking fee or tax */
  seatsTotal: number;
}) {
  const gc = stack.gc;
  if (!gc) return null;
  const b = breakdown(counter, stack);
  const tickets = b.counter + b.fee;
  const notes = stack.warnings.filter((w) => isGiftWarning(w, gc.vendor) && !/leftover|lost|forfeit|left to pay|^₹/i.test(w));
  const missed = seatsTotal - gc.face;
  return (
    <section className={s.trick} aria-labelledby="trick-title">
      <h3 id="trick-title">The gift card trick</h3>
      <p className={s.trickLead}>
        Buy {giftCards(gc)} for {gc.brand}, paying {inr(gc.cost)} on {gc.vendor}. It pays for {missed > 0 ? `${inr(gc.face)} of your seats` : "your seats"}.
        {stack.payAtCheckout > 0 && ` You pay ${restOf(stack.payAtCheckout, missed)} separately on ${place}.`}
      </p>
      <ul>
        <li>{gc.vendor} sells the card for less than it is worth. That difference is your saving.</li>
        {gc.leftover > 0 ? (
          <li>
            {inr(gc.leftover)} is left on the card{gc.leftoverKept === false ? " and is lost." : " for another time."}
          </li>
        ) : gc.leftoverKept === null ? (
          <li>Buy the exact amount. It is not certain that a leftover balance can be used again.</li>
        ) : (
          <li>Nothing is left on the card after this booking.{gc.leftoverKept === false ? " It works only once." : ""}</li>
        )}
        {!!gc.paymentModes?.length && <li>
          Pay for the gift card by {paidBy(gc.paymentModes)}
          {gc.code && <> and enter code {gc.code}</>}.
        </li>}
        {[...new Set(notes.map(tidy))].map((n) => (
          <li key={n}>{n}</li>
        ))}
        <li>
          <b>
            {checkFirst
              ? `Start the booking on ${place} first, but do not pay. Check the seats cost ${inr(seatsTotal)}, ${inr(tickets)} in all, then buy the card and go back to use it.`
              : `Buy the card before you open ${place}.`}
          </b>
        </li>
      </ul>
    </section>
  );
}
