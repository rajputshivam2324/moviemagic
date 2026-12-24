// BMS msl surfacing-offers → offers table (fully automated, no curation).
// Source: GET /api/bms-offers/v2/surfacing-offers/msl/<ET>?venueCode (captured by ingest/bms-direct).
// The feed gives id + title + marketing text only — parsed conservatively like the PVR feed:
// unparsable offers are stored with status UNPARSED so the solver never recommends them.
import { db, schema, now } from "../db/client";
import { like } from "drizzle-orm";
import { classifyOffer } from "./offer-rules";
import { forget } from "../lib/live/context";

export interface BmsOfferRaw {
  id: string;
  title: string;
  desc: string;
  venueCode?: string;
}

// bank/wallet tokens → provider label (matched against id + title + desc text)
const BANK_TOKENS: Array<[RegExp, string]> = [
  [/icici/i, "ICICI"], [/hdfc/i, "HDFC"], [/axis/i, "AXIS"], [/state bank|\bsbi\b/i, "SBI"],
  [/kotak/i, "KOTAK"], [/\byes\s*(?:bank|private)?\b/i, "YES_BANK"], [/bandhan|\bbanddc/i, "BANDHAN"],
  [/\bau\b.*bank|au small/i, "AU"], [/idfc/i, "IDFC"], [/indusind/i, "INDUSIND"], [/federal/i, "FEDERAL"],
  [/\brbl\b/i, "RBL"], [/hsbc/i, "HSBC"], [/citibank|\bciti\b/i, "CITI"], [/standard chartered|\bscb\b/i, "SCB"],
  [/american express|\bamex\b/i, "AMEX"], [/bank of baroda|\bbob\b/i, "BOB"], [/punjab national|\bpnb\b/i, "PNB"],
  [/canara/i, "CANARA"], [/union bank/i, "UNION"], [/bank of india|\bboi\b/i, "BOI"], [/\buco\b/i, "UCO"],
  [/indian bank/i, "INDIAN_BANK"], [/central bank/i, "CBOI"], [/karnataka bank/i, "KBL"],
  [/city union/i, "CUB"], [/j&k|jammu/i, "JK_BANK"], [/south indian/i, "SIB"], [/\bdbs\b/i, "DBS"],
  [/paytm/i, "PAYTM"], [/amazon\s*pay/i, "AMAZON_PAY"], [/mobikwik/i, "MOBIKWIK"], [/freecharge/i, "FREECHARGE"],
  [/airtel/i, "AIRTEL"], [/jupiter/i, "JUPITER"], [/onecard/i, "ONECARD"], [/tata\s*neu/i, "TATA_NEU"],
  [/\bbajaj\b/i, "BAJAJ"], [/slice/i, "SLICE"], [/navi/i, "NAVI"],
];

function detectInstrument(text: string): string | null {
  for (const [re, label] of BANK_TOKENS) if (re.test(text)) return label;
  return null;
}

// tokens above that are payment apps, not card issuers
const APP_TOKENS = new Set(["PAYTM", "AMAZON_PAY", "MOBIKWIK", "FREECHARGE", "AIRTEL", "JUPITER"]);

export async function persistBmsOffers(raw: BmsOfferRaw[]): Promise<{ ingested: number; unparsed: number; skipped: number }> {
  const ts = now();
  let ingested = 0;
  let unparsed = 0;
  let skipped = 0;
  for (const o of raw) {
    if (!o.id) { skipped++; continue; }
    const instrument = detectInstrument(`${o.id} ${o.title ?? ""} ${o.desc ?? ""}`);
    const { status, ...c } = classifyOffer({
      title: o.title || o.id,
      tnc: o.desc ?? "",
      bank: instrument && !APP_TOKENS.has(instrument) ? instrument : "",
    });
    const parsedOk = status !== "UNPARSED";

    const row = {
      id: `bms-${o.id}`,
      name: (o.title || o.id).slice(0, 120),
      ...c,
      provider: c.stackGroup === "PROMO" ? "BMS|*" : c.provider,
      capUnit: "TXN" as const,
      maxDiscountedTickets: null,
      spendGate: null,
      channelScope: ["BMS"] as string[],
      notes: [
        `bms msl ${o.id}`,
        o.venueCode ? `venue ${o.venueCode}` : null,
        (o.desc ?? "").slice(0, 180) || null,
      ].filter(Boolean).join(" · "),
      tncUrl: null,
      sourceUrl: "https://in.bookmyshow.com/offers/",
      confidence: parsedOk ? 80 : 40, // marketing-text-derived, no structured T&C → lower than PVR feed
      validTill: null,
      status,
      lastVerified: ts,
    };

    const { id: _id, ...set } = row;
    await db.insert(schema.offers).values(row).onConflictDoUpdate({ target: schema.offers.id, set });
    if (parsedOk) ingested++; else unparsed++;
  }
  forget("offers");
  return { ingested, unparsed, skipped };
}

if (process.argv[1]?.endsWith("bms-offers.ts")) {
  // re-read the stored rows with today's rules (the raw text is kept in name and notes)
  const rows = await db.select().from(schema.offers).where(like(schema.offers.id, "bms-%"));
  await persistBmsOffers(
    rows.map((r) => ({
      id: r.id.slice(4),
      title: r.name,
      desc: (r.notes ?? "").split(" · ").filter((p) => !/^(bms msl|venue) /.test(p)).join(" · "),
    })),
  );
  for (const o of await db.select().from(schema.offers).where(like(schema.offers.id, "bms-%")))
    console.log(`  [${o.status}] ${o.stackGroup} ${o.provider} ${o.kind} ${o.value} | ${o.name}`);
}
