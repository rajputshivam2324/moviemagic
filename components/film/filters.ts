import type { CinemaShows, ShowChip } from "@/lib/data/view-types";

export type Sort = "cheapest" | "soonest" | "saving";
export const SORTS: { id: Sort; label: string }[] = [
  { id: "cheapest", label: "Cheapest" },
  { id: "soonest", label: "Soonest" },
  { id: "saving", label: "Biggest saving" },
];
export const toSort = (v: unknown): Sort => (v === "soonest" || v === "saving" ? v : "cheapest");

export type Slot = "any" | "morning" | "afternoon" | "evening" | "night";
export const SLOTS: { id: Slot; label: string }[] = [
  { id: "any", label: "Any time" },
  { id: "morning", label: "Morning, before 12" },
  { id: "afternoon", label: "Afternoon, 12 to 5" },
  { id: "evening", label: "Evening, 5 to 9" },
  { id: "night", label: "Night, after 9" },
];

/** India has no daylight saving, so a fixed offset is exact. */
const hourIST = (ms: number) => new Date(ms + 5.5 * 3_600_000).getUTCHours();

function inSlot(ms: number, slot: Slot): boolean {
  if (slot === "any") return true;
  const h = hourIST(ms);
  if (slot === "morning") return h >= 5 && h < 12;
  if (slot === "afternoon") return h >= 12 && h < 17;
  if (slot === "evening") return h >= 17 && h < 21;
  return h >= 21 || h < 5;
}

/** What leaves your pocket on the day. It is above `effective` when part of the
 *  saving is cashback, so this is the price the film page shows and budgets on. */
export const payOn = (x: ShowChip) => x.payNow ?? x.effective;

export interface Row {
  cinema: Omit<CinemaShows, "chain">;
  shows: ShowChip[];
  /** cheapest price to pay among the visible shows, and the full price of that show */
  from: number | null;
  counter: number | null;
  /** rupees of that price which come back afterwards as cashback */
  later: number;
  /** that price was not read on the site it is for */
  estimated: boolean;
  saves: number;
}

/** The shows you can pay for with `budget` on the day. A show with
 *  no price yet cannot be said to fit. */
export const withinBudget = (rows: Row[], budget: number) =>
  rows.map((r) => ({ ...r.cinema, shows: r.shows.filter((x) => (payOn(x) ?? Infinity) <= budget) }));

export const cheapestShow = (rows: Row[]) =>
  rows
    .flatMap((r) => r.shows.map((show) => ({ show, cinema: r.cinema.name })))
    .reduce<{ show: ShowChip; cinema: string } | null>(
      (a, x) => (payOn(x.show) !== null && (!a || payOn(x.show)! < payOn(a.show)!) ? x : a),
      null,
    );

export function filterCinemas(
  cinemas: Omit<CinemaShows, "chain">[],
  { sort, format, slot, query }: { sort: Sort; format: string; slot: Slot; query: string },
): Row[] {
  const q = query.trim().toLowerCase();
  const rows: Row[] = [];
  for (const cinema of cinemas) {
    if (q && !cinema.name.toLowerCase().includes(q)) continue;
    const shows = cinema.shows.filter((x) => (!format || x.format === format) && inSlot(x.startsAt, slot));
    if (!shows.length) continue;
    let best: { pay: number; counter: number; later: number; estimated: boolean } | null = null;
    let saves = 0;
    for (const x of shows) {
      const pay = payOn(x);
      if (x.counter === null || x.effective === null || pay === null) continue;
      const saving = x.counter - pay;
      if (!best || pay < best.pay || (pay === best.pay && saving > best.counter - best.pay))
        best = { pay, counter: x.counter, later: pay - x.effective, estimated: x.estimated };
      saves = Math.max(saves, x.counter - x.effective);
    }
    rows.push({ cinema, shows, from: best?.pay ?? null, counter: best?.counter ?? null, later: best?.later ?? 0, estimated: !!best?.estimated, saves });
  }
  const byPrice = (a: Row, b: Row) => (a.from ?? 0) - (b.from ?? 0) || a.cinema.name.localeCompare(b.cinema.name);
  const order: (a: Row, b: Row) => number =
    sort === "soonest"
      ? (a, b) => a.shows[0].startsAt - b.shows[0].startsAt || byPrice(a, b)
      : sort === "saving"
        ? (a, b) => b.saves - a.saves || byPrice(a, b)
        : byPrice;
  // a cinema with no price yet goes last, however the rest are sorted
  rows.sort((a, b) => Number(a.from === null) - Number(b.from === null) || order(a, b));
  return rows;
}
