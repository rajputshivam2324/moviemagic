// The same building is listed under different names by different sellers.
// Merge only when the names agree once noise is removed, and never on a guess.
import { titleCase } from "@/lib/labels";

const NOISE = new Set(["cinema", "cinemas", "the", "mall", "new", "pepsi", "hdfc", "millennia", "kings"]);
const SAME: Record<string, string> = { sec: "sector", east: "e", west: "w" };
const PLACES: Record<string, string> = {
  delhi: "delhi", gurgaon: "gurugram", gurugram: "gurugram", noida: "noida", ghaziabad: "ghaziabad", faridabad: "faridabad",
  mumbai: "mumbai", bengaluru: "bengaluru", bangalore: "bengaluru", hyderabad: "hyderabad", chennai: "chennai",
  pune: "pune", kolkata: "kolkata", ahmedabad: "ahmedabad", jaipur: "jaipur", lucknow: "lucknow",
};

/** PVR prefixes names with whatever it is promoting ("King's PVR Vikaspuri"). */
export const dropPromoPrefix = (name: string) => name.replace(/^[A-Z][A-Za-z]+['’]s\s+(?=.*\b(PVR|INOX)\b)/, "").trim();

export function displayCinema(name: string): string {
  const s = dropPromoPrefix(name).replace(/[_|]+/g, " ").replace(/\s+/g, " ").trim();
  const letters = s.replace(/[^A-Za-z]/g, "");
  return letters.length > 8 && letters === letters.toUpperCase() ? titleCase(s) : s;
}

/** The words that identify a building, in order, and the cities mentioned. */
function split(text: string): { words: string[]; places: string[] } {
  const places = new Set<string>();
  const words = new Set<string>();
  for (const raw of text.toLowerCase().replace(/['’`]/g, "").split(/[^a-z0-9]+/).filter(Boolean)) {
    const w = SAME[raw] ?? raw;
    if (PLACES[w]) places.add(PLACES[w]);
    else if (!NOISE.has(w)) words.add(w);
  }
  return { words: [...words], places: [...places] };
}

export function cinemaIdentity(name: string): { key: string; places: string[] } {
  const { words, places } = split(dropPromoPrefix(name));
  return { key: words.sort().join(" "), places };
}

/** "PVR Sangam, R.K. Puram, New Delhi": the name before the locality, and the city after it. */
function beforeLocality(name: string): { words: string[]; places: string[] } | null {
  const parts = dropPromoPrefix(name).split(",");
  if (parts.length < 2) return null;
  const { places } = split(parts[parts.length - 1]);
  const { words } = split(parts[0]);
  // a bare brand ("PVR") says nothing about which building
  return places.length && words.length >= 2 ? { words, places } : null;
}

const shares = (a: string[], b: string[]) => !a.length || !b.length || a.some((p) => b.includes(p));

/** Maps each cinema id to the id that represents its building. */
export function mergeCinemas(cinemas: { id: string; name: string }[]): Map<string, string> {
  const groups = new Map<string, { id: string; places: string[] }[]>();
  const out = new Map<string, string>();
  // District names are the cleaner ones, so let them lead
  const ordered = [...cinemas].sort((a, b) => Number(/['’]s\s/.test(a.name)) - Number(/['’]s\s/.test(b.name)) || a.id.localeCompare(b.id));

  // first, names that agree word for word
  for (const c of ordered) {
    const { key, places } = cinemaIdentity(c.name);
    const list = groups.get(key) ?? [];
    const match = key.includes(" ") ? list.find((g) => shares(g.places, places)) : undefined;
    if (match) out.set(c.id, match.id);
    else {
      list.push({ id: c.id, places });
      groups.set(key, list);
      out.set(c.id, c.id);
    }
  }

  // then a seller that adds the locality: "X, Locality, City" is also "X City" or
  // "X Locality City", but only if no other building in that city begins with X
  const buildings = new Map<string, { names: string[]; places: Set<string> }>();
  for (const c of ordered) {
    const id = out.get(c.id)!;
    const building = buildings.get(id) ?? { names: [], places: new Set<string>() };
    building.names.push(c.name);
    for (const p of cinemaIdentity(c.name).places) building.places.add(p);
    buildings.set(id, building);
  }
  for (const [id, building] of buildings) {
    for (const name of building.names) {
      const short = beforeLocality(name);
      if (!short) continue;
      const rivals = [...buildings].filter(
        ([other, b]) =>
          other !== id &&
          shares([...b.places], short.places) &&
          b.names.some((n) => {
            const { words } = split(dropPromoPrefix(n));
            return short.words.every((w, i) => words[i] === w);
          }),
      );
      if (rivals.length !== 1) continue;
      const [otherId, other] = rivals[0];
      // the other name must be X itself, plus at most words this one also states
      const full = new Set(split(dropPromoPrefix(name)).words);
      const same = other.names.some((n) => {
        const { words } = split(dropPromoPrefix(n));
        return words.length >= short.words.length && words.every((w) => full.has(w));
      });
      if (!other.places.size || !same) continue;
      building.names.push(...other.names);
      for (const p of other.places) building.places.add(p);
      buildings.delete(otherId);
      for (const [cinema, at] of out) if (at === otherId) out.set(cinema, id);
      break;
    }
  }
  return out;
}

export function formatLabel(format: string): string {
  const words = format.toUpperCase().split(/[\s\-_|]+/).filter((w) => w && w !== "MS");
  const dims = words.filter((w) => /^(2D|3D|4DX|4DX-3D)$/.test(w));
  const rest = words.filter((w) => !dims.includes(w)).map((w) => (/^(IMAX|ICE|PXL|4K|4DX|SCREENX|MX4D|\d[\d.]*)$/.test(w) ? (w === "SCREENX" ? "ScreenX" : w) : w.charAt(0) + w.slice(1).toLowerCase()));
  return [...rest, ...dims].join(" ") || "2D";
}
