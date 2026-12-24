// Turns one priced route into ticket lines that add up exactly:
// counter + fee − offer − gift card = pay today; pay today − cashback = final.
import { inr } from "@/lib/format";
import type { FlowGc, FlowStack } from "@/lib/data/flow-types";

export interface Breakdown {
  counter: number;
  /** processing fee the booking site adds when a card offer is used */
  fee: number;
  offer: number;
  gift: number;
  payToday: number;
  cashback: number;
  final: number;
  /** face value to buy when a gift card is part of the route */
  face: number;
}

export function breakdown(counter: number, stack: FlowStack): Breakdown {
  const fee = Number(stack.warnings.join(" ").match(/₹(\d+)[^.]*processing fee/i)?.[1] ?? 0);
  const payToday = stack.outNow;
  const gross = counter + fee;
  const instant = stack.offers.some((o) => !o.kind.startsWith("CASHBACK"));
  const face = stack.gc?.face ?? 0;
  let gift = 0;
  if (stack.gc) {
    // without an instant offer the whole difference is the gift card's doing
    gift = instant ? Math.min(Math.max(0, face - stack.gc.cost), gross - payToday) : gross - payToday;
  }
  const offer = gross - payToday - gift;
  return {
    counter,
    fee,
    offer,
    gift,
    payToday,
    cashback: payToday - stack.effectiveLater,
    final: stack.effectiveLater,
    face,
  };
}

/** "a ₹800 gift card", or "gift cards of ₹500 and ₹250". */
export function giftCards(gc: FlowGc): string {
  if (!gc.cards || gc.cards.length < 2) return `a ${inr(gc.face)} gift card`;
  const amounts = gc.cards.map(inr);
  return `gift cards of ${amounts.slice(0, -1).join(", ")} and ${amounts.at(-1)}`;
}

/** What is still paid on the booking site once the gift card is used. A gift
 *  card pays for seats only, so this has at least the booking fee and tax in it.
 *  `missed` is the part of the seat price the card does not reach. */
export const restOf = (rest: number, missed: number) =>
  missed > 0
    ? rest > missed
      ? `the other ${inr(rest)}: ${inr(missed)} of the seat price, plus booking fee and tax`
      : `the other ${inr(rest)} of the seat price`
    : `the ${inr(rest)} booking fee and tax`;

/** Why an offer is listed but never suggested, in words; null when it can lead. */
export const doubt = (o: { leads: boolean; confirmed: boolean }, place: string) =>
  o.leads ? null : o.confirmed ? `Only some cinemas take part, check in the ${place} app` : "Reported, not confirmed by the bank";

/** "Any PNB card" reads as "any PNB card" inside a sentence. */
export const holder = (who: string) => who.replace(/^Any /, "any ");

export const seatName = (name: string) =>
  name.toLowerCase().replace(/(^|[\s\-/(])\p{L}/gu, (c) => c.toUpperCase());

/** Offer names arrive as marketing copy. */
export const tidy = (text: string) =>
  text
    .replace(/[!*]+/g, "")
    .replace(/\bvouchers?\b/gi, (w) => (w.toLowerCase().endsWith("s") ? "gift cards" : "gift card"))
    .replace(/verify T&C:\s*/i, "")
    .replace(/T&Cs?/g, "terms")
    .replace(/\bMOV\b/g, "minimum")
    .replace(/\bBOGO\b/g, "buy 1 get 1")
    .replace(/\s{2,}/g, " ")
    .trim();
