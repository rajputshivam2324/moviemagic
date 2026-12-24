// Which shows' seat maps a scheduled run reads. Pure, no db.
export interface SeatCandidate {
  showId: string;
  city: string;
  cinemaId: string;
  startsAt: number;
  filmShows: number; // shows of this film in this city within the window
  fetchedAt: number | null; // of the stored map; null or 0 = none
}

export const SEATS_FROM_MS = 30 * 60_000;
export const SEATS_UNTIL_MS = 8 * 3_600_000;
// The site shows a map for 60 minutes and runs are 20 apart: a map older than
// this would expire before the run after next, so it counts as missing.
export const SEATS_AGAIN_MS = 35 * 60_000;
export const SEATS_PER_CINEMA = 2;

/** Cities take turns. Within one: shows without a usable map first, then the
 *  busiest films, then the oldest map, then the soonest show. */
export function pickShows(all: SeatCandidate[], now: number, max: number): string[] {
  const have = (c: SeatCandidate) => (c.fetchedAt != null && now - c.fetchedAt < SEATS_AGAIN_MS ? 1 : 0);
  const cities = new Map<string, SeatCandidate[]>();
  for (const c of all) {
    if (c.startsAt < now + SEATS_FROM_MS || c.startsAt > now + SEATS_UNTIL_MS) continue;
    const list = cities.get(c.city);
    if (list) list.push(c);
    else cities.set(c.city, [c]);
  }
  const queues = [...cities.values()].map((list) =>
    list.sort(
      (a, b) =>
        have(a) - have(b) || b.filmShows - a.filmShows || (a.fetchedAt ?? 0) - (b.fetchedAt ?? 0) || a.startsAt - b.startsAt || (a.showId < b.showId ? -1 : 1),
    ),
  );
  const used = new Map<string, number>(); // picks per cinema this run
  const out: string[] = [];
  while (out.length < max && queues.some((q) => q.length))
    for (const q of queues) {
      if (out.length >= max) break;
      for (let c = q.shift(); c; c = q.shift()) {
        const n = used.get(c.cinemaId) ?? 0;
        if (n >= SEATS_PER_CINEMA) continue;
        used.set(c.cinemaId, n + 1);
        out.push(c.showId);
        break;
      }
    }
  return out;
}
