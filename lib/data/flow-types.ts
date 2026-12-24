// The show page's discount guide: the server sends the solver's inputs and the
// client prices any seat selection with lib/engine/market.ts. No db imports.
import type { GCDeal, Offer, Profile } from "@/lib/engine/solver";

export const MAX_QTY = 8;

export type MediumId = "DISTRICT" | "PVR_DIRECT" | "PVR_COUNTER" | "BMS" | "CHAIN_SITE";

/** A place the ticket can be booked. We only ever link to its front page. */
export interface Medium {
  id: MediumId;
  label: string; // "District", "PVR", "BookMyShow", "Cinepolis"
  url: string; // landing page; link through /go/<showId>?on=<id>
  confirmed: boolean; // we know it sells this cinema
  priceIsEstimate: boolean; // base price was read on District, not here
  feeIsEstimate: boolean;
  /** booking fee a ticket, before GST: a percentage of the base (13 = 13%)… */
  feePct: number | null;
  /** …or a flat ₹ amount. Exactly one of the two is set. */
  feeFlat: number | null;
  feeCap?: number; // most a percentage fee comes to
  feeInclGst?: boolean; // the flat fee is all in, so no GST is added
  counter?: boolean; // bought in person: an extra option, nothing to open or search
  noGiftCard?: boolean; // this cinema does not take the brand's gift cards
  note: string | null; // a caveat to show with this medium
}

export type PayloadGc = GCDeal & { url: string | null };
export type PayloadOffer = Offer & { lastVerified: number | null };

export interface FlowPayload {
  classes: { name: string; base: number }[]; // cheapest first; empty = no seat prices yet
  mediums: Medium[]; // District first
  offers: PayloadOffer[]; // only those usable on one of `mediums`
  gcDeals: PayloadGc[]; // only this cinema's brands, fresh and verified
  profile: Profile;
  weekday: number; // 0 = Sunday, IST
  gstPct: number;
}

/** The gift card trick in facts. null = the seller's listing does not say. */
export interface FlowGc {
  vendor: string; // who sells it
  brand: string; // where it spends
  discountPct: number;
  face: number; // total face value to buy; never more than the seat price
  cards: number[] | null; // the denominations to buy; null = one card typed in as exactly `face`
  cost: number; // what you pay the seller
  uncovered: number; // still to pay at checkout: booking fee, GST and any seat price the cards miss
  leftover: number; // balance left on the card after this booking
  leftoverKept: boolean | null; // false = a one-time voucher, any balance is lost
  url: string | null;
  usageType: string;
  oneCardPerTxn: boolean;
  maxPerBooking: number | null; // cards allowed in one booking; null = not stated
  paymentModes: string[] | null; // how to buy the card at this discount
  code: string | null; // checkout code to enter on the seller's site
}

export interface FlowOffer {
  name: string;
  kind: string;
  code: string | null;
  url: string | null;
  tncUrl: string | null;
}

/** One way of paying, priced for one selection on one medium. */
export interface FlowStack {
  id: string;
  headline: string;
  summary: string;
  steps: string[];
  tips: string[]; // how to pay at this place; also the last of `steps`
  warnings: string[];
  payAtCheckout: number;
  gcPurchase: number;
  outNow: number;
  cashbackLater: number;
  effectiveLater: number;
  savingsPct: number;
  payWith: string | null;
  gc: FlowGc | null;
  offers: FlowOffer[];
  offerIds: string[];
}

/** One discount on one medium, judged on the current selection. */
export interface OfferLine {
  id: string;
  type: "offer" | "gift-card";
  name: string;
  who: string; // "Anyone", "ICICI Rubyx"
  access: "anyone" | "yours" | "needs"; // needs = not in the visitor's wallet
  perk: string; // "25% off, up to ₹150"
  code: string | null;
  saves: number; // ₹ on this selection, used alone; 0 when it does not work
  cashback: boolean; // the saving arrives later
  works: boolean;
  /** false = only reported (coupon site, news) */
  confirmed: boolean;
  leads: boolean; // may set the headline or a suggested route; false = list only
  whyNot: string | null; // "Needs 2 tickets", "Fri and Sat only", "Minimum ₹300"
  terms: string[];
  sourceUrl: string | null;
  stack: FlowStack | null; // the best route using it; null when it does not work
  gc: FlowGc | null; // for a gift card that works: what to buy, used alone (matches `saves`)
}
