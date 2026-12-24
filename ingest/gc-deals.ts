// Gift-card deal auto-refresh — live discount % from vendor pages (plain HTTP, no browser).
// Sources verified Nov 13 2026 (probe /tmp/opencode/probe/gc/*):
//   GYFTR-HDFCSMARTBUY  __NEXT_DATA__ spcsproductStore → per-denom promo % (SBFLAT12 = 15%)
//   16ARENA             data-amount + aria-label "₹5,000, pay ₹4,400" → exact per-denom %
//   DEALZY              og:title "Flat 10% Off" (+ any amount up to ₹5,000)
//   HUBBLE              listing page shelf badges → brand → live %
//   MAGICPIN            og:title "Flat 4% Off" + Product JSON-LD offers (InStock denoms)
//   ZINGOY              Product AggregateOffer denoms; % stays 0 (Zingcoins cashback model)
//   WOOHOO              sitemap.xml → brand product URL → SSR "Flat N% Off" (catalogsearch is dead)
// Rule: parse structured truth or LEAVE the existing row untouched — never write a guessed %.
import { eq } from "drizzle-orm";
import { db, schema, now } from "../db/client";
import { dayIST, dayStartIST } from "../lib/format";
import { HOST_TAG } from "./budget";
import { forget } from "../lib/live/context";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

/** A seller that answers 403 or 429 is not asked again until the next day. */
async function get(url: string): Promise<string> {
  const key = `gc${HOST_TAG}:${new URL(url).hostname}:blocked`;
  const [held] = await db.select().from(schema.fetchState).where(eq(schema.fetchState.key, key));
  if (held && held.lockedUntil > Date.now()) throw new Error(`refused us today, not asking again: ${url}`);
  const res = await fetch(url, { headers: { "user-agent": UA, "accept-language": "en-IN", accept: "text/html" }, redirect: "follow" });
  if (res.status === 403 || res.status === 429) {
    const set = { lockedUntil: dayStartIST(dayIST(1)), failedAt: Date.now(), lastError: `HTTP ${res.status}` };
    await db.insert(schema.fetchState).values({ key, ...set }).onConflictDoUpdate({ target: schema.fetchState.key, set });
  }
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return await res.text();
}

interface GcRow {
  id: string;
  vendor: string;
  brand: string;
  discountPct: number;
  denominations: number[] | null;
  customAmount: number;
  usageType: string;
  maxPerTxn: number | null;
  minAmount?: number | null; // only when the seller's page states them
  maxAmount?: number | null;
  paymentModes: string[];
  redeemOn: string;
  stackingNote: string | null;
  deepLink: string | null;
  tiers?: { method: string; pct: number; code: string }[] | null;
  sourceUrl: string;
  confidence: number;
}

// Woohoo's cinema terms, read on 25 Dec 2026. Its page does not carry them in
// a form worth parsing: Cinepolis takes one card a booking, website and app
// only; PVR combines several, and sources disagree on whether a balance is kept.
const WOOHOO_TERMS: Record<string, { maxPerTxn: number | null; note: string }> = {
  PVR: { maxPerTxn: null, note: "several cards can be used in one booking; leftover: sources disagree" },
  CINEPOLIS: { maxPerTxn: 1, note: "one card per booking; website and app only; leftover: not stated" },
};

/** The discount depends on how you pay, and each way has its own code. */
export function parseWoohoo(html: string, brand: string, redeemOn: string, slug: string): GcRow {
  const METHOD: [RegExp, string][] = [[/upi/i, "UPI"], [/debit/i, "debit card"], [/credit/i, "credit card or net banking"]];
  const tiers = [...html.matchAll(/promotional-offer-item__title">([^<]*)<\/div><div class="promotional-offer-item__description">Get (\d+)% Discount<\/div><\/div><div class="promotional-offer-item__coupon"><span class="promotional-offer-item__coupon-code">([A-Z0-9]+)</g)]
    .map(([, title, pct, code]) => ({ method: METHOD.find(([re]) => re.test(title))?.[1] ?? title, pct: Number(pct), code }))
    .sort((a, b) => b.pct - a.pct);
  const pct = tiers[0]?.pct ?? Number(/(\d{1,2})\s*%\s*off/i.exec(html)?.[1]);
  if (!pct) throw new Error(`woohoo ${slug}: no % off in SSR`);
  const range = /"type":"RANGE","min":"(\d+)","max":"(\d+)"/.exec(html);
  const apart = /cannot combine the Gift Card offer with other/i.test(html);
  const redeem = /product-type__badge--redeem">([^<]+)</.exec(html)?.[1];
  const terms = WOOHOO_TERMS[brand];
  return {
    id: `WOOHOO|${brand}`,
    vendor: "WOOHOO",
    brand,
    discountPct: pct,
    tiers: tiers.length ? tiers : null,
    denominations: null,
    customAmount: 1,
    usageType: "UNCLEAR",
    maxPerTxn: terms?.maxPerTxn ?? null,
    paymentModes: ["UPI", "CARD", "NETBANKING"],
    minAmount: range ? Number(range[1]) : null,
    maxAmount: range ? Number(range[2]) : null,
    redeemOn,
    stackingNote: [`woohoo "${pct}% off" by UPI`, terms?.note, apart ? "terms: not combinable with other promotions" : null, redeem ? `seller says: ${redeem}` : null].filter(Boolean).join("; "),
    deepLink: `https://www.woohoo.in/${slug}`,
    sourceUrl: `https://www.woohoo.in/${slug}`,
    confidence: 80,
  };
}

// live refresh: fetch all vendor pages, parse, persist verified rows. Importable from run.ts.
export async function refreshGcDeals(): Promise<{ updated: number; skipped: number; report: string[] }> {
const out: GcRow[] = [];
const report: string[] = [];

// ---------- 1. GYFTR-HDFCSMARTBUY | PVR ----------
try {
  const html = await get("https://www.gyftr.com/instantvouchers/pvr-gift-vouchers");
  const m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new Error("no __NEXT_DATA__");
  const nd = JSON.parse(m[1]);
  // locate the spcsproductStore array anywhere in the tree
  let denoms: Array<{ price: number; name: string; promoVal: number; qty: number; dType: string; code: string }> = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    const rec = node as Record<string, unknown>;
    const store = rec.spcsproductStore;
    if (store && typeof store === "object") {
      for (const list of Object.values(store as Record<string, unknown>)) {
        if (!Array.isArray(list)) continue;
        for (const it of list as Array<Record<string, unknown>>) {
          const price = Number(it.price);
          if (!price) continue;
          denoms.push({
            price,
            name: String(it.name ?? ""),
            promoVal: Number(it.default_promocode_value ?? 0),
            qty: Number(it.available_qty ?? 0),
            dType: String(it.d_type ?? "F"),
            code: String(it.default_promocode ?? ""),
          });
        }
      }
    }
    Object.values(rec).forEach(walk);
  };
  walk(nd);
  const inStock = denoms.filter((d) => d.qty > 0);
  if (!inStock.length) throw new Error("gyftr: 0 in-stock denoms");
  const pcts = [...new Set(inStock.map((d) => d.promoVal))];
  const pct = Math.max(...pcts); // checkout applies the promo — highest advertised
  out.push({
    id: "GYFTR-HDFCSMARTBUY|PVR",
    vendor: "GYFTR-HDFCSMARTBUY",
    brand: "PVR",
    discountPct: pct,
    denominations: inStock.map((d) => d.price).sort((a, b) => a - b),
    customAmount: inStock.some((d) => d.dType !== "F") ? 1 : 0,
    usageType: "ONE_TIME",
    maxPerTxn: null,
    paymentModes: ["CARD"],
    redeemOn: "PVR_DIRECT",
    stackingNote: `promo ${inStock[0].code} (${pct}%); one-time use; leftover forfeited; cannot club with APP100; some GVs PVR-only`,
    deepLink: "https://www.gyftr.com/instantvouchers/pvr-gift-vouchers",
    sourceUrl: "https://www.gyftr.com/instantvouchers/pvr-gift-vouchers",
    confidence: 92,
  });
  report.push(`GYFTR-HDFCSMARTBUY|PVR: ${pct}% · ${inStock.length} denoms in stock`);
} catch (e) {
  report.push(`GYFTR-HDFCSMARTBUY|PVR: SKIP (${String(e).slice(0, 60)})`);
}

// ---------- 2. 16ARENA | PVR ----------
try {
  const html = await get("https://shop.16arena.com/gift-vouchers/entertainment/pvr");
  const rows = [...html.matchAll(/data-amount="(\d+)"[^>]*aria-label="₹[\d,]+,\s*pay\s*₹([\d,]+)"/g)].map((m) => ({
    face: Number(m[1]),
    pay: Number(m[2].replace(/,/g, "")),
  }));
  if (!rows.length) throw new Error("16arena: no denom buttons");
  const pcts = rows.map((r) => Math.round((1 - r.pay / r.face) * 100));
  const pct = Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length);
  out.push({
    id: "16ARENA|PVR",
    vendor: "16ARENA",
    brand: "PVR",
    discountPct: pct,
    denominations: rows.map((r) => r.face).sort((a, b) => a - b),
    customAmount: 0,
    usageType: "MULTI",
    maxPerTxn: null,
    paymentModes: ["UPI", "CARD"],
    redeemOn: "PVR_DIRECT",
    stackingNote: `pay-matrix live: ${rows[0].face}→${rows[0].pay}; Arena Coins can add ~3% more`,
    deepLink: "https://shop.16arena.com/gift-vouchers/entertainment/pvr",
    sourceUrl: "https://shop.16arena.com/gift-vouchers/entertainment/pvr",
    confidence: 93,
  });
  report.push(`16ARENA|PVR: ${pct}% · ${rows.length} denoms`);
} catch (e) {
  report.push(`16ARENA|PVR: SKIP (${String(e).slice(0, 60)})`);
}

// ---------- 3. DEALZY | PVR ----------
try {
  const html = await get("https://dealzy.app/buy/pvr-cinemas-gift-card");
  const t = /content="([^"]*flat\s*(\d{1,2})\s*%\s*off[^"]*)"/i.exec(html) ?? /<title>[^<]*flat\s*(\d{1,2})\s*%\s*off/i.exec(html);
  if (!t) throw new Error("dealzy: no flat % in meta");
  const pct = Number(/flat\s*(\d{1,2})\s*%\s*off/i.exec(t[1])?.[1] ?? t[1]);
  if (!pct) throw new Error("dealzy: pct=0");
  const stated = /(?:up to|upto)\D{0,10}₹?\s?([\d,]{3,6})\s*(?:per card|per card\.)/i.exec(html)?.[1];
  const maxAmt = stated ? Number(stated.replace(/,/g, "")) : null;
  out.push({
    id: "DEALZY|PVR",
    vendor: "DEALZY",
    brand: "PVR",
    discountPct: pct,
    denominations: null,
    customAmount: 1,
    usageType: "MULTI",
    maxPerTxn: null,
    paymentModes: ["UPI", "CARD"],
    redeemOn: "PVR_DIRECT",
    maxAmount: maxAmt,
    stackingNote: maxAmt ? `any amount up to ₹${maxAmt.toLocaleString("en-IN")}/card at flat ${pct}%` : `flat ${pct}%`,
    deepLink: "https://dealzy.app/buy/pvr-cinemas-gift-card",
    sourceUrl: "https://dealzy.app/buy/pvr-cinemas-gift-card",
    confidence: 88,
  });
  report.push(`DEALZY|PVR: ${pct}% (custom ≤ ₹${maxAmt ?? "?"})`);
} catch (e) {
  report.push(`DEALZY|PVR: SKIP (${String(e).slice(0, 60)})`);
}

// ---------- 4. HUBBLE (listing: brand → live badge %) ----------
try {
  const html = await get("https://www.myhubble.money/gift-cards");
  // each card is one <a class="b-shelf__tile">…</a> — parse within the tile span so
  // adjacent cards can never consume each other's text
  const cards: Array<{ name: string; pct: number }> = [];
  for (const tile of html.matchAll(/<a class="b-shelf__tile"[\s\S]*?<\/a>/g)) {
    const name = /b-shelf__name" title="([^"]+)"/.exec(tile[0])?.[1];
    const pct = Number(/b-shelf__off[^>]*>(\d{1,2})\s*%/.exec(tile[0])?.[1]);
    if (name && pct) cards.push({ name, pct });
  }
  if (!cards.length) throw new Error("hubble: no shelf cards");
  for (const c of cards) {
    const name = c.name.toUpperCase();
    const pct = c.pct;
    const brand = name.includes("BOOKMYSHOW") ? "BMS" : name.replace(/[^A-Z]+/g, "_");
    const redeemOn = brand === "BMS" ? "BMS" : brand === "PVR" ? "PVR_DIRECT" : "CHAIN_SITE";
    if (!["PVR", "BMS"].includes(brand)) continue; // only cinema brands we track
    out.push({
      id: `HUBBLE|${brand}`,
      vendor: "HUBBLE",
      brand,
      discountPct: pct,
      denominations: null,
      customAmount: 1,
      usageType: "ONE_TIME",
      maxPerTxn: 1,
      paymentModes: ["UPI", "CARD"],
      redeemOn,
      stackingNote: `hubble live badge ${pct}%; one card per transaction; stacks with brand offers`,
      deepLink: `https://offers.myhubble.money/buy-gift-card/${brand === "PVR" ? "pvr" : "bookmyshow"}`,
      sourceUrl: "https://www.myhubble.money/gift-cards",
      confidence: 86,
    });
    report.push(`HUBBLE|${brand}: ${pct}%`);
  }
} catch (e) {
  report.push(`HUBBLE|*: SKIP (${String(e).slice(0, 60)})`);
}

// ---------- 5. MAGICPIN | BMS ----------
try {
  const html = await get("https://magicpin.in/Bookmyshow-offers/1974/");
  const pctM = /flat\s*(\d{1,2})\s*%\s*off/i.exec(html);
  if (!pctM) throw new Error("magicpin: no flat % in meta");
  const pct = Number(pctM[1]);
  // Product JSON-LD offers (InStock only)
  const offers: number[] = [];
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const ld = JSON.parse(m[1]);
      const prod = Array.isArray(ld) ? ld.find((x: { "@type"?: string }) => x?.["@type"] === "Product") : ld?.["@type"] === "Product" ? ld : null;
      const offs = (prod?.offers as { offers?: Array<{ price: number; availability: string }> })?.offers ?? [];
      for (const o of offs) {
        if (o?.availability?.includes("InStock") && o.price) offers.push(Number(o.price));
      }
    } catch {}
  }
  const denoms = [...new Set(offers)].sort((a, b) => a - b);
  out.push({
    id: "MAGICPIN|BMS",
    vendor: "MAGICPIN",
    brand: "BMS",
    discountPct: pct,
    denominations: denoms.length ? denoms : null,
    customAmount: 0,
    usageType: "MULTI",
    maxPerTxn: null,
    paymentModes: ["UPI", "CARD"],
    redeemOn: "BMS",
    stackingNote: denoms.length ? `denoms ${denoms.join("/")} in stock` : null,
    deepLink: "https://magicpin.in/Bookmyshow-offers/1974/",
    sourceUrl: "https://magicpin.in/Bookmyshow-offers/1974/",
    confidence: 84,
  });
  report.push(`MAGICPIN|BMS: ${pct}% · ${denoms.length} denoms`);
} catch (e) {
  report.push(`MAGICPIN|BMS: SKIP (${String(e).slice(0, 60)})`);
}

// ---------- 6. ZINGOY | BMS (cashback model — truth is 0 instant + Zingcoins) ----------
try {
  const html = await get("https://www.zingoy.com/gift-cards/bookmyshow");
  let low: number | null = null;
  let high: number | null = null;
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const ld = JSON.parse(m[1]);
      if (ld?.["@type"] === "Product" && ld.offers?.["@type"] === "AggregateOffer") {
        low = Number(ld.offers.lowPrice) || low;
        high = Number(ld.offers.highPrice) || high;
      }
    } catch {}
  }
  const headlinePct = /(\d{1,2})\s*%\s*off/i.exec(html)?.[1];
  const pct = headlinePct ? Number(headlinePct) : 0;
  out.push({
    id: "ZINGOY|BMS",
    vendor: "ZINGOY",
    brand: "BMS",
    discountPct: 0, // what it advertises comes back later as Zingcoins: not a price cut
    denominations: low && high && low < high ? [low, high] : null,
    customAmount: 0,
    usageType: "MULTI",
    maxPerTxn: null,
    paymentModes: ["UPI", "CARD"],
    redeemOn: "BMS",
    stackingNote: `no instant discount: ${pct ? `${pct}% ` : ""}cashback later as Zingcoins`,
    deepLink: "https://www.zingoy.com/gift-cards/bookmyshow",
    sourceUrl: "https://www.zingoy.com/gift-cards/bookmyshow",
    confidence: 65,
  });
  report.push(`ZINGOY|BMS: ${pct}% later${low ? ` · denoms ${low}-${high}` : ""}`);
} catch (e) {
  report.push(`ZINGOY|BMS: SKIP (${String(e).slice(0, 60)})`);
}

// ---------- 7. WOOHOO (sitemap → brand product page → SSR flat %) ----------
try {
  const sm = await get("https://www.woohoo.in/sitemap.xml");
  const cinemaBrands: Array<{ brand: string; redeemOn: string }> = [
    { brand: "PVR", redeemOn: "PVR_DIRECT" },
    { brand: "CINEPOLIS", redeemOn: "CHAIN_SITE" },
  ];
  for (const { brand, redeemOn } of cinemaBrands) {
    try {
      const brandTok = brand === "PVR" ? /pvr|inox/ : new RegExp(brand.toLowerCase());
      const slugs = [...new Set(
        [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)]
          .map((m) => m[1].split("/").pop() ?? "")
          .filter((s) => s && brandTok.test(s)),
      )].sort((a, b) => Number(b.includes("pvr")) - Number(a.includes("pvr"))); // prefer exact pvr slug
      if (!slugs.length) throw new Error(`woohoo sitemap: no ${brand} entry`);
      const row = parseWoohoo(await get(`https://www.woohoo.in/${slugs[0]}`), brand, redeemOn, slugs[0]);
      out.push(row);
      report.push(`WOOHOO|${brand}: ${row.discountPct}% (via ${slugs[0]})`);
    } catch (e) {
      report.push(`WOOHOO|${brand}: SKIP (${String(e).slice(0, 60)})`);
    }
  }
} catch (e) {
  report.push(`WOOHOO|*: SKIP (${String(e).slice(0, 60)})`);
}

// ---------- persist (only verified rows — others untouched) ----------
  const { updated } = await persistGcDeals(out);
  return { updated, skipped: report.filter((r) => r.includes("SKIP")).length, report };
}

export async function persistGcDeals(rows: GcRow[]): Promise<{ updated: number }> {
  const ts = now();
  let updated = 0;
  for (const r of rows) {
    await db
      .insert(schema.gcDeals)
      .values({ ...r, fetchedAt: ts })
      .onConflictDoUpdate({
        target: schema.gcDeals.id,
        set: {
          discountPct: r.discountPct,
          denominations: r.denominations,
          customAmount: r.customAmount,
          usageType: r.usageType,
          maxPerTxn: r.maxPerTxn,
          tiers: r.tiers ?? null,
          minAmount: r.minAmount ?? null,
          maxAmount: r.maxAmount ?? null,
          paymentModes: r.paymentModes,
          redeemOn: r.redeemOn,
          stackingNote: r.stackingNote,
          deepLink: r.deepLink,
          sourceUrl: r.sourceUrl,
          confidence: r.confidence,
          fetchedAt: ts,
        },
      });
    updated++;
  }
  forget("gc");
  return { updated };
}

if (process.argv[1]?.endsWith("gc-deals.ts")) {
  const { updated, skipped, report } = await refreshGcDeals();
  console.log(report.join("\n"));
  const all = await db.select().from(schema.gcDeals);
  console.log(`\ngcDeals updated=${updated} skipped=${skipped} total=${all.length}`);
  for (const g of all) console.log(`  ${g.id}: ${g.discountPct}% (fetched ${new Date(g.fetchedAt).toISOString().slice(0, 16)})`);
}
