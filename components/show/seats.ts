// The hall as the picker needs it: seats by id, the best seats to suggest, and
// the picked seats as priced lines. Pure, no React.
import type { SeatMap } from "@/lib/data/view-types";

export interface Seat {
  id: string;
  /** "K7" */
  name: string;
  row: string;
  number: string;
  col: number;
  area: string;
  price: number;
  free: boolean;
  /** row position, 0 = furthest from the screen */
  depth: number;
}

export interface Hall {
  /** first column in use, so the grid starts at its left edge */
  first: number;
  width: number;
  /** back row first */
  rows: Seat[][];
  byId: Map<string, Seat>;
}

export function readHall(map: SeatMap): Hall {
  const rows: Seat[][] = [];
  const byId = new Map<string, Seat>();
  let first = Infinity;
  let last = -Infinity;
  for (const area of map.areas)
    for (const row of area.rows) {
      const depth = rows.length;
      const seats = row.seats.map((x): Seat => {
        first = Math.min(first, x.col);
        last = Math.max(last, x.col);
        return {
          id: `${area.name}:${row.label}:${x.col}`,
          name: `${row.label}${x.label}`,
          row: row.label,
          number: x.label,
          col: x.col,
          area: area.name,
          price: area.price,
          free: x.free,
          depth,
        };
      });
      seats.sort((a, b) => a.col - b.col);
      for (const seat of seats) byId.set(seat.id, seat);
      rows.push(seats);
    }
  if (!byId.size) return { first: 0, width: 1, rows, byId };
  return { first, width: last - first + 1, rows, byId };
}

/** Lower is better: two-thirds of the way back from the screen, near the middle. */
function score(hall: Hall, depth: number, centre: number) {
  const back = hall.rows.length > 1 ? 1 - depth / (hall.rows.length - 1) : 1;
  return Math.abs(back - 2 / 3) + Math.abs(centre - (hall.first + (hall.width - 1) / 2)) / hall.width;
}

/** `n` free seats side by side if there are any; otherwise the `n` best singles.
 *  `area` keeps to one seat class. */
export function bestSeats(hall: Hall, n: number, area?: string): { ids: string[]; together: boolean } {
  const wanted = (x: Seat) => x.free && (area === undefined || x.area === area);
  let best: Seat[] | null = null;
  let bestScore = Infinity;
  for (const row of hall.rows) {
    let run: Seat[] = [];
    for (const seat of row) {
      const joined = run.length > 0 && seat.col === run[run.length - 1].col + 1;
      run = !wanted(seat) ? [] : joined ? [...run, seat] : [seat];
      if (run.length < n) continue;
      const block = run.slice(-n);
      const at = score(hall, seat.depth, (block[0].col + seat.col) / 2);
      if (at < bestScore) [best, bestScore] = [block, at];
    }
  }
  if (best) return { ids: best.map((x) => x.id), together: true };
  const singles = hall.rows
    .flat()
    .filter(wanted)
    .sort((a, b) => score(hall, a.depth, a.col) - score(hall, b.depth, b.col))
    .slice(0, n);
  return { ids: singles.map((x) => x.id), together: false };
}

/** Picked seats, back to front and left to right. */
export const seatsOf = (hall: Hall, ids: string[]): Seat[] =>
  ids
    .map((id) => hall.byId.get(id))
    .filter((x): x is Seat => !!x)
    .sort((a, b) => a.depth - b.depth || a.col - b.col);

export function linesOf(seats: Seat[]): { name: string; base: number; qty: number }[] {
  const lines = new Map<string, { name: string; base: number; qty: number }>();
  for (const x of seats) {
    const line = lines.get(x.area);
    if (line) line.qty++;
    else lines.set(x.area, { name: x.area, base: x.price, qty: 1 });
  }
  return [...lines.values()];
}
