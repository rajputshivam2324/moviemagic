// What a visitor can say they hold: built from the providers of live offers.
import { cache } from "react";
import { loadOffers } from "./load";
import { isConfirmed } from "@/lib/engine/confirmed";
import { providerKey } from "@/lib/engine/provider";
import { bankName, providerLabel } from "@/lib/labels";
import { perkText } from "@/lib/engine/market";
import { DEFAULT_WALLETS } from "@/lib/engine/solver";
import type { Offer } from "@/lib/engine/solver";
import type { Instrument, InstrumentGroup } from "./view-types";

// rough rupees on a two-ticket booking, only for picking the headline perk
const worth = (o: Offer) =>
  o.kind === "PERCENT" || o.kind === "CASHBACK_PCT" ? Math.min(o.cap ?? 999, o.value * 6)
  : o.kind === "BOGO" ? (o.cap ?? 300)
  : o.kind === "BOGO_PERCENT" ? (o.cap ?? 150)
  : (o.cap ?? o.value);

export const getInstruments = cache(async (): Promise<InstrumentGroup[]> => {
  const items = new Map<string, { kind: InstrumentGroup["kind"]; group: string; id: string; offers: Offer[] }>();
  const add = (kind: InstrumentGroup["kind"], group: string, id: string, o?: Offer) => {
    const key = providerKey(id);
    const item = items.get(key) ?? { kind, group, id, offers: [] as Offer[] };
    if (o) item.offers.push(o);
    items.set(key, item);
  };
  for (const o of await loadOffers()) {
    if (o.stackGroup === "BANK") add("cards", `${bankName(o.provider.split("|")[0])}`, o.provider, o);
    else if (o.stackGroup === "WALLET") add("wallets", "Payment apps", o.provider, o);
    else if (o.stackGroup === "MEMBERSHIP" || o.stackGroup === "POINTS") add("memberships", "Memberships", o.provider, o);
  }

  const groups = new Map<string, InstrumentGroup>();
  for (const it of items.values()) {
    const g = groups.get(it.group) ?? { name: it.group, kind: it.kind, items: [] };
    // an "any X card" holder gets only the any-card offers; a named card gets both
    const own = providerKey(it.id);
    const anyCard = own.includes("|") ? items.get(`${own.split("|")[0]}|*`) : undefined;
    const offers = anyCard && !own.endsWith("|*") ? [...it.offers, ...anyCard.offers] : it.offers;
    const best = [...offers].sort((a, b) => Number(isConfirmed(b)) - Number(isConfirmed(a)) || worth(b) - worth(a))[0];
    const item: Instrument = {
      id: it.id,
      label: providerLabel(it.id),
      offerCount: offers.length,
      bestPerk: best ? `${perkText(best)}${isConfirmed(best) ? "" : " (reported)"}` : "",
    };
    g.items.push(item);
    groups.set(it.group, g);
  }
  const order = { cards: 0, wallets: 1, memberships: 2 };
  for (const g of groups.values()) g.items.sort((a, b) => Number(b.id.endsWith("|*")) - Number(a.id.endsWith("|*")) || a.label.localeCompare(b.label));
  return [...groups.values()].sort((a, b) => order[a.kind] - order[b.kind] || a.name.localeCompare(b.name));
});

export async function knownIds(): Promise<{ cards: Set<string>; memberships: Set<string>; wallets: Set<string> }> {
  const groups = await getInstruments();
  const of = (kind: InstrumentGroup["kind"]) => new Set(groups.filter((g) => g.kind === kind).flatMap((g) => g.items.map((i) => i.id)));
  const wallets = of("wallets");
  for (const w of DEFAULT_WALLETS) wallets.add(w);
  return { cards: of("cards"), memberships: of("memberships"), wallets };
}
