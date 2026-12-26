// PVR first-party offers feed → offers table (fully automated, no curation).
// Source: POST api3.pvrcinemas.com/api/v1/offer/list {id:0, city, payment:false}
// Every offer arrives with bank, card type, T&C text and validity — parsed conservatively:
// unparsable offers are stored with status UNPARSED so the solver never recommends them.
import { db, schema, now } from "../db/client";
import { and, like, lt } from "drizzle-orm";
import { classifyOffer } from "./offer-rules";
import { sourceFetch } from "./source-fetch";
import { forget } from "../lib/live/context";

const API = "https://api3.pvrcinemas.com/api/v1";
const HEADERS: Record<string, string> = {
  "content-type": "application/json",
  authorization: "Bearer",
  chain: "PVR",
  city: "Delhi",
  appversion: "1.0",
  platform: "WEBSITE",
  country: "INDIA",
  origin: "https://www.pvrcinemas.com",
  referer: "https://www.pvrcinemas.com/",
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
};

interface PvrOffer {
  id: string;
  vouId: number;
  vouDesc: string;
  type?: string;
  bank?: string;
  bankVouType?: string;
  bankVouTypeSub?: string;
  discAppPayType?: string;
  discAppPer?: number | null;
  discOn?: string | null;
  tnc?: string[];
  validFrom?: string | null;
  validTo?: string | null;
  cities?: unknown;
}

const rs = (s: string) => s.replace(/,?\s*(and|&)?\s*convenience fee.*$/i, "");

const classify = (o: PvrOffer) =>
  classifyOffer({
    title: o.vouDesc,
    tnc: Array.isArray(o.tnc) ? o.tnc.join(" ") : String(o.tnc ?? ""),
    bank: o.bank || ((o.type ?? "").toLowerCase() === "bank" ? "Bank" : ""),
  });

/** "credit cards only", when the offer is not for every kind of card */
const cardNote = (sub?: string) => (sub && !sub.includes(",") ? `${sub.toLowerCase()}s only` : null);

export async function scrapePvrOffers(): Promise<{ ingested: number; unparsed: number; skipped: number }> {
  const text = await sourceFetch("pvr", `${API}/offer/list`, () => ({
    method: "POST",
    headers: HEADERS,
    body: JSON.stringify({ id: 0, city: "Delhi", payment: false }),
  }));
  const body = JSON.parse(text) as { output?: { offers?: PvrOffer[] } };
  const feed = body.output?.offers ?? [];

  const ts = now();
  let ingested = 0;
  let unparsed = 0;
  let skipped = 0;

  for (const o of feed) {
    if (!o.vouDesc) { skipped++; continue; }
    const { status: parsed, ...c } = classify(o);
    const until = o.validTo ? new Date(o.validTo.replace(" ", "T") + "Z").getTime() : NaN;
    const validToMs = Number.isNaN(until) ? null : until; // PVR sometimes sends a date we cannot read
    const status = validToMs && validToMs < ts ? "STALE" : parsed;
    const parsedOk = parsed !== "UNPARSED";

    const row = {
      id: `pvr-feed-${o.vouId}`,
      name: rs(o.vouDesc).slice(0, 120),
      ...c,
      capUnit: "TXN" as const,
      maxDiscountedTickets: null,
      spendGate: null,
      channelScope: ["PVR_DIRECT"] as string[],
      notes: [cardNote(o.bankVouTypeSub), `pvr vouId ${o.vouId}`].filter(Boolean).join(" · "),
      tncUrl: null,
      sourceUrl: "https://www.pvrcinemas.com/offers",
      confidence: parsedOk ? 95 : 40,
      validTill: validToMs,
      status,
      lastVerified: ts,
    };

    // every column we derive is refreshed, so a better reading replaces an old one
    const { id: _id, ...set } = row;
    await db.insert(schema.offers).values(row).onConflictDoUpdate({ target: schema.offers.id, set });
    if (parsedOk) ingested++; else unparsed++;
  }

  // offers PVR no longer lists are over
  if (feed.length)
    await db
      .update(schema.offers)
      .set({ status: "STALE" })
      .where(and(like(schema.offers.id, "pvr-feed-%"), lt(schema.offers.lastVerified, ts)));
  forget("offers");
  return { ingested, unparsed, skipped };
}

if (process.argv[1]?.endsWith("pvr-offers.ts")) {
  const r = await scrapePvrOffers();
  console.log(`pvr offers feed: ingested=${r.ingested} unparsed=${r.unparsed} skipped=${r.skipped}`);
  const rows = await db.select().from(schema.offers).where(like(schema.offers.id, "pvr-feed-%"));
  for (const o of rows.sort((a, b) => a.status.localeCompare(b.status)))
    console.log(
      `  ${o.status.padEnd(11)} ${o.stackGroup.padEnd(6)} ${o.provider.padEnd(28)} ${o.kind} ${o.value}${o.cap ? ` cap ${o.cap}` : ""}${o.mov ? ` mov ${o.mov}` : ""} | ${o.name.slice(0, 60)}`,
    );
}
