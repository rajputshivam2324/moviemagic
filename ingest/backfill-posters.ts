// Backfill movie posters from BMS catalog + movie pages (real Chrome session).
// BMS explore JSON-LD carries {name, url, image} per movie — one load covers the
// BMS catalog; movie pages fill in anything missing. District-only leftovers keep
// the tile fallback in the UI.
import { chromium } from "playwright";
import { db, schema, now } from "../db/client";
import { movieKey } from "./types";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const browser = await chromium.launch({ headless: true, channel: "chrome" as never, args: ["--disable-blink-features=AutomationControlled", "--no-sandbox", "--disable-dev-shm-usage"] });
const ctx = await browser.newContext({ userAgent: UA, locale: "en-IN", viewport: { width: 1366, height: 900 }, timezoneId: "Asia/Kolkata" });
const page = await ctx.newPage();
await page.goto("https://in.bookmyshow.com/", { waitUntil: "domcontentloaded", timeout: 90_000 });
await page.waitForTimeout(2000);
await page.goto("https://in.bookmyshow.com/explore/movies-delhi", { waitUntil: "domcontentloaded", timeout: 90_000 });
await page.waitForTimeout(6000);

// DOM-first: movie cards carry href `/movies/delhi/<slug>/ET<digits>` + poster img + title
const domPosters = await page.evaluate(() => {
  const out: Array<{ et: string; slug: string; title: string; img: string | null }> = [];
  const seen = new Set<string>();
  for (const a of document.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    const href = a.getAttribute("href") ?? "";
    const m = /\/(?:delhi\/movies|movies\/delhi)\/([a-z0-9-]+)\/ET(\d{6,10})/.exec(href);
    if (!m || seen.has(m[2])) continue;
    seen.add(m[2]);
    const img = a.querySelector("img") as HTMLImageElement | null;
    const imgSrc = img?.getAttribute("data-src") ?? img?.getAttribute("srcset")?.split(" ")[0] ?? img?.getAttribute("src") ?? "";
    const poster = /movie|event/i.test(imgSrc) && imgSrc.startsWith("http") ? imgSrc.split("?")[0] : null;
    const title =
      img?.getAttribute("alt")?.trim() ||
      a.getAttribute("aria-label")?.trim() ||
      a.innerText.trim().split("\n")[0] ||
      m[1];
    out.push({ et: `ET${m[2]}`, slug: m[1], title, img: poster });
  }
  return out;
});
const ld = (await page.evaluate(() =>
  [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent ?? ""),
)) as string[];
console.log("dom cards:", domPosters.length, "| json-ld blocks:", ld.length);
for (const txt of ld) {
  try {
    const j = JSON.parse(txt);
    const push = (o: unknown) => {
      if (!o || typeof o !== "object") return;
      const rec = o as { itemListElement?: unknown[]; name?: string; url?: string; image?: string | string[] };
      if (Array.isArray(rec.itemListElement)) rec.itemListElement.forEach(push);
      else if (rec.url) {
        const m = /\/(?:delhi\/movies|movies\/delhi)\/([a-z0-9-]+)\/ET(\d{6,10})/.exec(rec.url ?? "");
        if (!m) return;
        const img = Array.isArray(rec.image) ? rec.image[0] : rec.image;
        const hit = domPosters.find((d) => d.et === `ET${m[2]}`);
        if (hit && !hit.img && img && img.startsWith("http")) hit.img = img;
        if (hit && rec.name) hit.title = rec.name;
      }
    };
    push(j);
  } catch {}
}
const hits = new Map<string, { et: string; slug: string; title: string; image: string | null }>();
for (const d of domPosters) hits.set(d.et, { et: d.et, slug: d.slug, title: d.title, image: d.img });
// integrity: BMS poster URLs embed their own event code — reject any image
// whose URL names a different ET (mis-scraped art)
for (const h of hits.values()) {
  if (h.image && !h.image.toLowerCase().includes(h.et.toLowerCase())) h.image = null;
}
console.log("catalog hits:", hits.size, "| with image:", [...hits.values()].filter((h) => h.image).length);
for (const h of hits.values()) console.log("  ", h.et, h.title, "→", h.image?.slice(0, 70));

// movie pages for hits lacking an image (JSON-LD Movie nodes there carry image)
let loaded = 0;
for (const h of hits.values()) {
  if (h.image || loaded >= 8) continue;
  try {
    await page.goto(`https://in.bookmyshow.com/delhi/movies/${h.slug}/${h.et}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.waitForTimeout(1200);
    const img = await page.evaluate(() => {
      for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
        try {
          const j = JSON.parse(s.textContent ?? "");
          const cands = Array.isArray(j) ? j : [j];
          for (const c of cands) {
            const im = (c as { image?: string | string[] })?.image;
            if (im) return Array.isArray(im) ? im[0] : im;
          }
        } catch {}
      }
      return null;
    });
    if (img && img.startsWith("http") && img.includes(h.et.toLowerCase())) {
      h.image = img;
      loaded++;
    }
  } catch {}
}
console.log("after movie pages: with image =", [...hits.values()].filter((h) => h.image).length);

// persist: match by movieKey(title, language-from-existing-db)
const movies = await db.select().from(schema.movies);
const updates: Array<{ id: string; title: string; img: string }> = [];
for (const m of movies) {
  if (m.posterUrl) continue;
  const key = movieKey(m.title, m.language);
  const hit = [...hits.values()].find((h) => {
    const hk = movieKey(h.title.replace(/\s*\(.*\)$/, ""), null); // strip "(Hindi)" suffixes
    return hk === key || movieKey(h.title, null) === key || key.includes(hk) || hk.includes(key.split("-")[0]);
  });
  if (hit?.image) updates.push({ id: m.id, title: m.title, img: hit.image });
}
for (const u of updates) {
  await db.update(schema.movies).set({ posterUrl: u.img, updatedAt: now() }).where(eqId(u.id));
}
console.log(`posters backfilled: ${updates.length}`);
for (const u of updates) console.log("  ", u.title, "→", u.img.slice(0, 80));
await browser.close();

import { eq } from "drizzle-orm";
function eqId(id: string) {
  return eq(schema.movies.id, id);
}
