// Seat classes of one listing: display names, and each class's own fee.
import { titleCase } from "@/lib/labels";
import { GST_PCT } from "./price";

// a few hundred distinct class names, tens of thousands of rows
const names = new Map<string, string>();
function display(key: string): string {
  let name = names.get(key);
  if (name === undefined) names.set(key, (name = titleCase(key.replace(/[_|]+/g, " ").trim())));
  return name;
}

export interface SeatClass {
  name: string;
  base: number;
  fee: number;
}

const counterPrice = (s: SeatClass) => s.base + s.fee + Math.round((s.fee * GST_PCT) / 100);

/** `raw.seats` is the listing's own price list; older rows only have the show's. */
export function seatClasses(
  classes: Record<string, number> | null,
  base: number | null,
  fee: number | null,
  raw: unknown,
): SeatClass[] {
  if (base == null) return []; // not priced yet: never guess
  const own = (raw as { seats?: Record<string, { price: number; fee: number }> } | null)?.seats;
  const list = own
    ? Object.entries(own).map(([key, v]) => [key, v.price, v.fee] as const)
    : Object.entries(classes ?? {}).map(([key, price]) => [key, price, fee ?? 0] as const);
  const out = new Map<string, SeatClass>();
  for (const [key, price, ownFee] of list) {
    if (!(price > 0)) continue;
    const name = display(key);
    const next = { name, base: price, fee: ownFee };
    const seen = out.get(name);
    if (!seen || counterPrice(next) < counterPrice(seen)) out.set(name, next);
  }
  return [...out.values()].sort((a, b) => counterPrice(a) - counterPrice(b));
}
