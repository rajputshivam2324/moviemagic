// The plain answer for the picked seats, at most four ways: without any card, at
// the cinema counter, with a card, and at full price. Only places we know sell the
// cinema count, but for the counter, which never sets the price to beat.
import { headlineOn, type Line, type priceOn } from "@/lib/engine/market";
import type { FlowPayload, FlowStack, Medium, MediumId, OfferLine } from "@/lib/data/flow-types";

export type Quote = ReturnType<typeof priceOn> & { medium: Medium };

export interface Route {
  kind: "nocard" | "counter" | "mine" | "needs" | "full";
  medium: Medium;
  stack: FlowStack;
  total: number;
  /** against the full price on the same site, as the ticket counts it */
  saves: number;
  counter: number;
  /** what to put on the ticket; null is the visitor's own best */
  pick: string | null;
  /** for "needs": the best offer they could have, and others like it */
  offer?: OfferLine;
  others?: string[];
}

export const sameRoute = (a: FlowStack, b: FlowStack) =>
  a.effectiveLater === b.effectiveLater && a.offerIds.join() === b.offerIds.join() && a.gc?.vendor === b.gc?.vendor;

/** A held offer we will not suggest (unnamed cinemas, or only reported) that
 *  would beat every way we do suggest: worth a mention, not a route. */
export function maybeBetter(routes: Route[], quotes: Quote[]) {
  const toBeat = Math.min(...routes.filter((r) => r.kind !== "counter").map((r) => r.total));
  return (
    quotes
      .flatMap((q) => q.offers.map((offer) => ({ medium: q.medium, offer })))
      .filter(({ offer: o }) => o.access === "yours" && !o.leads && o.stack && o.stack.effectiveLater < toBeat)
      .sort((a, b) => a.offer.stack!.effectiveLater - b.offer.stack!.effectiveLater)[0] ?? null
  );
}

export function plainRoutes(payload: FlowPayload, lines: Line[], quotes: Quote[]): Route[] {
  const plain = headlineOn({ ...payload, offers: [], gcDeals: [] }, lines);
  const counterOn = (id: MediumId) => quotes.find((q) => q.medium.id === id)!.counter;
  const full: Route = { kind: "full", medium: plain.medium, stack: plain.stack, total: plain.effective, saves: 0, counter: plain.effective, pick: "full" };
  const route = (kind: Route["kind"], p: FlowPayload, pick: string | null): Route => {
    const r = headlineOn(p, lines);
    const counter = counterOn(r.medium.id);
    return { kind, medium: r.medium, stack: r.stack, total: r.effective, saves: counter - r.effective, counter, pick };
  };

  const out: Route[] = [];
  const nocard = route("nocard", { ...payload, profile: { ...payload.profile, cards: [], memberships: [] } }, "nocard");
  // a way is only worth showing if it beats paying full price at the cheapest site
  if (nocard.total < full.total) out.push(nocard);
  const toBeat = Math.min(full.total, nocard.total);
  const desk = quotes.find((q) => q.medium.counter);
  if (desk?.best.gc && desk.best.effectiveLater < toBeat)
    out.push({ kind: "counter", medium: desk.medium, stack: desk.best, total: desk.best.effectiveLater, saves: desk.counter - desk.best.effectiveLater, counter: desk.counter, pick: null });

  if (payload.profile.cards.length || payload.profile.memberships.length) {
    const mine = route("mine", payload, null);
    if (mine.total < toBeat) out.push(mine);
  } else {
    const possible = quotes
      .filter((q) => q.medium.confirmed)
      // only offers fit to lead: not reported ones, not ones tied to unnamed cinemas
      .flatMap((q) => q.offers.filter((o) => o.access === "needs" && o.leads && o.stack).map((o) => ({ q, o, stack: o.stack! })))
      .sort((a, b) => a.stack.effectiveLater - b.stack.effectiveLater);
    const best = possible[0];
    if (best && best.stack.effectiveLater < toBeat)
      out.push({
        kind: "needs",
        medium: best.q.medium,
        stack: best.stack,
        total: best.stack.effectiveLater,
        saves: best.q.counter - best.stack.effectiveLater,
        counter: best.q.counter,
        pick: best.o.id,
        offer: best.o,
        others: [...new Set(possible.filter((x) => x.stack.effectiveLater < toBeat).map((x) => x.o.who))].filter((w) => w !== best.o.who).slice(0, 2),
      });
  }
  out.push(full);
  return out;
}
