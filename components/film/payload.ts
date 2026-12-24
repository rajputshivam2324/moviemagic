// A film can have nearly three thousand shows. They cross to the browser once,
// as one short string per cinema, and become objects there. Safe on both sides.
import type { CinemaShows } from "@/lib/data/view-types";

export interface PackedShows {
  base: number;
  kinds: [format: string | null, channel: string, estimated: boolean][];
  prices: [counter: number | null, effective: number | null, payNow: number | null][];
  hows: string[];
  /** id, name, how, from, saves, then "id(16)minutes,kind,price;..." */
  cinemas: [string, string, number, number | null, number, string][];
}

// show ids are 24 hex characters: 16 in base64
const packId = (hex: string) => btoa(String.fromCharCode(...hex.match(/../g)!.map((h) => parseInt(h, 16))));
const unpackId = (packed: string) => Array.from(atob(packed), (c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");

/** Position of `value` in `list`, adding it the first time. */
function table<T>(list: T[]) {
  const seen = new Map<string, number>();
  return (value: T) => {
    const key = JSON.stringify(value);
    let i = seen.get(key);
    if (i === undefined) seen.set(key, (i = list.push(value) - 1));
    return i;
  };
}

export function packShows(cinemas: CinemaShows[]): PackedShows {
  const first = Math.min(...cinemas.flatMap((c) => c.shows.map((x) => x.startsAt)));
  const p: PackedShows = { base: Number.isFinite(first) ? first : 0, kinds: [], prices: [], hows: [], cinemas: [] };
  const kind = table(p.kinds);
  const price = table(p.prices);
  const how = table(p.hows);
  for (const c of cinemas) {
    const shows = c.shows.map((x) => `${packId(x.showId)}${(x.startsAt - p.base) / 60_000},${kind([x.format, x.channel, x.estimated])},${price([x.counter, x.effective, x.payNow ?? x.effective])}`);
    p.cinemas.push([c.cinemaId, c.name, how(c.how), c.from, c.saves, shows.join(";")]);
  }
  return p;
}

export const unpackShows = (p: PackedShows): Omit<CinemaShows, "chain">[] =>
  p.cinemas.map(([cinemaId, name, how, from, saves, shows]) => ({
    cinemaId,
    name,
    how: p.hows[how],
    from,
    saves,
    shows: shows.split(";").map((row) => {
      const [minutes, kind, price] = row.slice(16).split(",");
      const [format, channel, estimated] = p.kinds[Number(kind)];
      const [counter, effective, payNow] = p.prices[Number(price)];
      return { showId: unpackId(row.slice(0, 16)), startsAt: p.base + Number(minutes) * 60_000, format, channel, estimated, counter, effective, payNow };
    }),
  }));
