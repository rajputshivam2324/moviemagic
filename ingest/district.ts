// District (district.in, Zomato/Eternal) adapter.
// The /movies page embeds schema.org ItemList JSON-LD:
//   {"@type":"ListItem","url":".../movies/{slug}-movie-tickets-MV235005","name":"Ramayana","image":"https://cdn..."}
// Per-movie showtimes live on the same {slug}-movie-tickets-MV{id} pages.
import { fetchText, dump } from "../lib/http";
import { extractJsonBlobs, deepFind } from "../lib/extract";
import { CITY, movieKey, titleFromSlug, type IngestResult, type NormMovie } from "./types";

const MV_URL = /(https:\/\/www\.district\.in)?\/movies\/([a-z0-9-]+-movie-tickets-MV\d+)/i;

export async function scrapeDistrict(): Promise<IngestResult> {
  const html = await fetchText("https://district.in/movies");
  await dump("district-movies", html);

  const movies = new Map<string, NormMovie>();
  const add = (title: string, poster?: string | null, districtId?: string) => {
    const t = title?.trim();
    if (!t || t.length < 2 || t.length > 80 || /^(all|select|more|view all|now showing)$/i.test(t)) return;
    const key = movieKey(t);
    if (!movies.has(key)) movies.set(key, { key, title: t, language: null, posterUrl: poster ?? null });
  };

  // Primary: schema.org ItemList JSON-LD
  for (const blob of extractJsonBlobs(html)) {
    const lists = deepFind(blob.data, /^itemListElement$/i, 50);
    for (const list of lists) {
      const items = Array.isArray(list.value) ? list.value : [];
      for (const it of items) {
        if (it?.["@type"] !== "ListItem") continue;
        const url: string = it.url ?? "";
        const m = url.match(MV_URL);
        if (!m) continue;
        add(it.name ?? titleFromSlug(m[2].replace(/-movie-tickets-MV\d+$/i, "")), it.image, m[2]);
      }
    }
  }

  // Fallback: anchor/href scan for the MV url pattern
  if (movies.size < 3) {
    const seen = new Set<string>();
    for (const m of html.matchAll(MV_URL)) {
      const slug = m[2];
      if (seen.has(slug)) continue;
      seen.add(slug);
      add(titleFromSlug(slug.replace(/-movie-tickets-MV\d+$/i, "")));
    }
  }

  return {
    channel: "DISTRICT",
    movies: [...movies.values()],
    cinemas: [],
    shows: [],
    debug: { htmlBytes: html.length, moviePages: "https://www.district.in/movies/{slug}-movie-tickets-MV{id}" },
  };
}
