// BookMyShow adapter — Cloudflare-protected SPA. We drive Playwright,
// record every JSON XHR (the catalog arrives via API after hydration),
// and fall back to DOM anchors if a known payload shows up in the DOM.
import { chromium } from "playwright";
import { dump } from "../lib/http";
import { CITY, detectChain, movieKey, titleFromSlug, type IngestResult, type NormCinema, type NormMovie } from "./types";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

interface XhrRecord {
  url: string;
  text: string;
}

export async function scrapeBms(): Promise<IngestResult> {
  const browser = await chromium.launch({
    headless: true,
    args: ["--disable-blink-features=AutomationControlled", "--no-sandbox"],
  });
  const ctx = await browser.newContext({ userAgent: UA, locale: "en-IN", viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();

  const xhrs: XhrRecord[] = [];
  page.on("response", async (res) => {
    try {
      const type = res.headers()["content-type"] ?? "";
      if (!type.includes("json")) return;
      const body = await res.text();
      if (body.length > 200) xhrs.push({ url: res.url(), text: body });
    } catch {
      /* response body unavailable — ignore */
    }
  });

  const movies = new Map<string, NormMovie>();
  const cinemas = new Map<string, NormCinema>();

  try {
    await page.goto("https://in.bookmyshow.com/ncr/movies", { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(4_000);
    // scroll to trigger lazy-loaded rows
    await page.mouse.wheel(0, 2000).catch(() => {});
    await page.waitForTimeout(2_000);

    const html = await page.content();
    await dump("bms-movies", html);

    // From recorded XHRs: movie-ish JSON keys anywhere in any payload
    for (const xhr of xhrs) {
      try {
        const data = JSON.parse(xhr.text);
        const walk = (node: unknown, depth: number) => {
          if (node == null || typeof node !== "object" || depth > 10) return;
          if (Array.isArray(node)) {
            node.forEach((n) => walk(n, depth + 1));
            return;
          }
          const rec = node as Record<string, unknown>;
          const title = (rec.eventTitle ?? rec.eventName ?? rec.movieName ?? rec.name) as string | undefined;
          const code = (rec.eventCode ?? rec.eventId ?? rec.id) as string | undefined;
          if (typeof title === "string" && title.length > 1 && title.length < 80 && typeof code !== "undefined") {
            const lang = (rec.eventLanguage ?? rec.language) as string | undefined;
            const key = movieKey(title, typeof lang === "string" ? lang : undefined);
            if (!movies.has(key)) {
              movies.set(key, {
                key,
                title,
                language: typeof lang === "string" ? lang : null,
                posterUrl: typeof rec.imgUrl === "string" ? (rec.imgUrl as string) : null,
              });
            }
          }
          Object.values(rec).forEach((v) => walk(v, depth + 1));
        };
        walk(data, 0);
      } catch {
        /* non-JSON body */
      }
    }

    // DOM anchor fallback once hydrated
    if (movies.size < 3) {
      const seen = new Set<string>();
      for (const m of html.matchAll(/\/ncr\/movies\/([a-z0-9-]+)\/?["?]/g)) {
        const slug = m[1];
        if (seen.has(slug)) continue;
        seen.add(slug);
        const title = titleFromSlug(slug);
        if (title.length > 1) movies.set(movieKey(title), { key: movieKey(title), title, language: null, posterUrl: null });
      }
    }

    // Cinema list
    await page.goto("https://in.bookmyshow.com/ncr/cinemas", { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(3_000);
    const cineHtml = await page.content();
    await dump("bms-cinemas", cineHtml);
    for (const m of cineHtml.matchAll(/\/ncr\/cinemas\/([a-z0-9-]+)\/?["?]/g)) {
      const slug = m[1];
      if (cinemas.has(slug)) continue;
      const name = titleFromSlug(slug);
      if (name.length < 3) continue;
      const chain = detectChain(name);
      cinemas.set(slug, { key: `${chain}-${slug}`, name, chain, city: CITY });
    }
  } finally {
    await browser.close();
  }

  const xhrList = xhrs.map((x) => x.url).slice(0, 15);
  return {
    channel: "BMS",
    movies: [...movies.values()],
    cinemas: [...cinemas.values()],
    shows: [],
    debug: { xhrCount: xhrs.length, xhrList, note: "shows phase pending: per-movie buytickets pages" },
  };
}
