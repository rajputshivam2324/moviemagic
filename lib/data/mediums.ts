// Where a cinema's tickets can be booked. We only ever link to front pages: no
// stored URL is ever a destination. Pure, no db.
import { DISTRICT_FEE_ESTIMATE } from "@/ingest/district-direct";
import { brandName } from "@/lib/labels";
import type { GCDeal } from "@/lib/engine/solver";
import type { Medium, MediumId } from "./flow-types";

/** PVR's fee a ticket before GST, as a share of the price. It is charged in
 *  steps: in 889 stored seat classes (December 2026) the median is 14.4% up to
 *  ₹330, 12-13% from there to ₹600, and never above ₹69. One checkout on
 *  25 Dec paid ₹44 on ₹310 (14.2%). 14 fits ordinary tickets without quoting
 *  low; the cap covers dear ones. */
export const PVR_FEE_PCT = 14;
export const PVR_FEE_CAP = 69;

/** Cinepolis' own site: ₹69 all in for two, one checkout on 25 Dec 2026. */
export const CINEPOLIS_FEE = 34.5;

// PVR INOX's gift card terms leave out these "management properties" (read
// 25 Dec 2026). Mall and city must both match.
const NO_PVR_CARD: [mall: RegExp, city: RegExp][] = [
  [/city cent(re|er)/i, /siliguri/i], [/acropolis/i, /siliguri/i], [/vega circle/i, /siliguri/i],
  [/west point/i, /gangtok/i], [/\bhind\b/i, /kolkata/i], [/\bnh[ -]?22\b/i, /panchkula/i],
  [/ambuja/i, /raipur/i], [/genesis/i, /bhiwadi/i], [/\babs\b/i, /jorhat/i], [/raj imperial/i, /surat/i],
  [/selvam/i, /vellore/i], [/shivpora/i, /srinagar/i], [/opulent/i, /ghaziabad/i], [/kesar/i, /gwalior/i],
  [/\bzora\b/i, /raipur/i], [/\bka mall/i, /jabalpur/i], [/transcube/i, /vadodara|baroda/i],
  [/\b(pvr|inox)\b/i, /\bleh\b/i], [/anjana/i, /\bagra\b/i],
];

export const takesNoPvrCard = (name: string, city = ""): boolean =>
  /\b(pvr|inox)\b/i.test(name) && NO_PVR_CARD.some(([mall, place]) => mall.test(name) && place.test(`${name} ${city.replace(/-/g, " ")}`));

const LANDING = {
  DISTRICT: "https://www.district.in/movies",
  PVR_DIRECT: "https://www.pvrcinemas.com/",
  BMS: "https://in.bookmyshow.com/",
  CINEPOLIS: "https://www.cinepolisindia.com/",
  MOVIETIME: "https://www.movietimecinemas.com/",
} as const;

/** The stored chain, except that older rows filed some chains under "OTHER". */
export function chainOf(chain: string, name: string): string {
  if (/\b(pvr|inox)\b/i.test(name)) return "PVR_INOX";
  if (/cin[eé]polis/i.test(name)) return "CINEPOLIS";
  if (/movie ?time/i.test(name)) return "MOVIETIME";
  return chain;
}

/** A gift card only works where its own brand sells. */
function takes(medium: MediumId, chain: string, brand: string): boolean {
  if (medium === "PVR_DIRECT") return brand === "PVR" || brand === "INOX";
  if (medium === "PVR_COUNTER") return false; // handled below: only cards sold as usable in person
  if (medium === "CHAIN_SITE") return brand === chain;
  return brand === medium; // BMS; there is no District card
}

export function gcFor<T extends GCDeal>(chain: string, mediums: Medium[], deals: T[]): T[] {
  const online = deals.filter((d) => d.confidence >= 60 && mediums.some((m) => m.id === d.redeemOn && !m.noGiftCard && takes(m.id, chain, d.brand)));
  if (!mediums.some((m) => m.id === "PVR_COUNTER")) return online;
  const inPerson = online
    .filter((d) => d.redeemOn === "PVR_DIRECT" && /in-?store|offline/i.test(d.stackingNote ?? ""))
    .map((d) => ({ ...d, id: `${d.id}@counter`, redeemOn: "PVR_COUNTER" }));
  return [...online, ...inPerson];
}

/** District first. `gc` only decides whether a chain's own site is proven. */
export function mediumsFor(cinema: { chain: string; name: string; city?: string }, ticketFee = DISTRICT_FEE_ESTIMATE, gc: GCDeal[] = []): Medium[] {
  const chain = chainOf(cinema.chain, cinema.name);
  const flat = { feePct: null, feeFlat: ticketFee, feeIsEstimate: true };
  const out: Medium[] = [
    { id: "DISTRICT", label: "District", url: LANDING.DISTRICT, confirmed: true, priceIsEstimate: false, ...flat, note: null },
  ];
  if (chain === "PVR_INOX") {
    const noCard = takesNoPvrCard(cinema.name, cinema.city);
    out.push({
      id: "PVR_DIRECT", label: "PVR", url: LANDING.PVR_DIRECT, confirmed: true, priceIsEstimate: true,
      feeIsEstimate: true, feePct: PVR_FEE_PCT, feeCap: PVR_FEE_CAP, feeFlat: null,
      noGiftCard: noCard, note: noCard ? "PVR gift cards are not accepted at this cinema." : null,
    });
    if (!noCard)
      out.push({
        id: "PVR_COUNTER", label: "PVR counter", url: LANDING.PVR_DIRECT, confirmed: false, counter: true,
        priceIsEstimate: true, feeIsEstimate: true, feePct: null, feeFlat: 0,
        note: "PVR has not confirmed that the counter charges no booking fee. Ask for the total before paying. Seats can sell out before you arrive.",
      });
  }
  out.push({
    id: "BMS", label: "BookMyShow", url: LANDING.BMS, confirmed: false, priceIsEstimate: true, ...flat,
    note: "We have not checked that BookMyShow lists this cinema.",
  });
  if (chain === "CINEPOLIS" || chain === "MOVIETIME") {
    const online = gc.some((d) => d.redeemOn === "CHAIN_SITE" && d.brand === chain && /redeem online/i.test(d.stackingNote ?? ""));
    const label = brandName(chain);
    out.push({
      id: "CHAIN_SITE", label, url: LANDING[chain], confirmed: online, priceIsEstimate: true, ...flat,
      ...(chain === "CINEPOLIS" ? { feeFlat: CINEPOLIS_FEE, feeInclGst: true } : {}),
      note: online ? null : `We have not checked that a ${label} gift card can be used to book online.`,
    });
  }
  return out;
}
