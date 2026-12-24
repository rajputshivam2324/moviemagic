// Builds what the pricing functions need for a show, and memoises the headline
// price: thousands of shows share a handful of chain, price and weekday mixes.
import type { Profile } from "@/lib/engine/solver";
import { bestRoute, howText } from "@/lib/engine/market";
import { weekdayIST } from "@/lib/format";
import type { FlowPayload } from "./flow-types";
import { loadOffers, loadGcDeals } from "./load";
import { chainOf, gcFor, mediumsFor, takesNoPvrCard } from "./mediums";
import type { SeatClass } from "./seats";

export const GST_PCT = 18;

export interface PricedShow {
  chain: string;
  cinemaName: string;
  city?: string;
  startsAt: number;
  classes: SeatClass[]; // cheapest first
}

export interface Quote {
  counter: number; // cheapest confirmed counter price
  effective: number; // best confirmed price with what the visitor holds
  payNow: number; // what leaves their pocket on the day; higher when cashback comes later
  channel: string; // the medium that gives it
  estimated: boolean; // its seat price was not seen there
  how: string;
}

export interface Pricer {
  offerCount: number;
  payload(show: PricedShow): FlowPayload;
  /** the cheapest class of a show for `qty` tickets; needs a priced show */
  quote(show: PricedShow, qty: number): Quote;
}

export async function makePricer(profile: Profile): Promise<Pricer> {
  const [offers, gcDeals] = await Promise.all([loadOffers(), loadGcDeals()]);
  const memo = new Map<string, Quote>();

  const payload: Pricer["payload"] = (show) => {
    const chain = chainOf(show.chain, show.cinemaName);
    const all = mediumsFor({ chain, name: show.cinemaName, city: show.city }, show.classes[0]?.fee || undefined, gcDeals);
    const cards = gcFor(chain, all, gcDeals);
    // a counter is only worth listing when a gift card can be spent there
    const mediums = all.filter((m) => !m.counter || cards.some((d) => d.redeemOn === m.id));
    // an offer of one chain's own site is stored under the chain's name
    const own = mediums.some((m) => m.id === "CHAIN_SITE");
    const scoped = offers.map((o) => (own && o.channelScope.includes(chain) ? { ...o, channelScope: [...o.channelScope, "CHAIN_SITE"] } : o));
    return {
      classes: show.classes.map(({ name, base }) => ({ name, base })),
      mediums,
      offers: scoped.filter((o) => mediums.some((m) => o.channelScope.includes(m.id))),
      gcDeals: cards.map(({ fetchedAt: _, sourceUrl, ...d }) => ({ ...d, url: d.deepLink ?? sourceUrl })),
      profile,
      weekday: weekdayIST(show.startsAt),
      gstPct: GST_PCT,
    };
  };

  return {
    offerCount: offers.length,
    payload,
    quote(show, qty) {
      const seat = show.classes[0];
      const key = `${chainOf(show.chain, show.cinemaName)}|${weekdayIST(show.startsAt)}|${seat.base}|${seat.fee}|${qty}|${takesNoPvrCard(show.cinemaName, show.city)}`;
      let hit = memo.get(key);
      if (!hit) {
        const p = payload(show);
        const r = bestRoute(p, [{ name: seat.name, base: seat.base, qty }]);
        memo.set(key, (hit = { counter: r.counter, effective: r.effective, payNow: r.stack.outNow, channel: r.medium.label, estimated: r.medium.priceIsEstimate, how: howText(r.stack, p) }));
      }
      return hit;
    },
  };
}
