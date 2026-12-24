// Turns stored ids and scraped strings into words people read. Pure, no db.
import { bankKey } from "./engine/provider";

const BANK_NAME: Record<string, string> = {
  AU: "AU Bank", AXIS: "Axis", BANDHAN: "Bandhan", BOBCARD: "BOBCARD", FEDERAL: "Federal Bank", HDFC: "HDFC",
  HSBC: "HSBC", ICICI: "ICICI", IDBI: "IDBI", IDFC: "IDFC FIRST", INDUSIND: "IndusInd", KOTAK: "Kotak", RBL: "RBL",
  RUPAY: "RuPay", SBI: "SBI", STANDARDCHARTERED: "Standard Chartered", YES: "Yes Bank", PNB: "PNB", PVR: "PVR",
};

const APP_NAME: Record<string, string> = {
  AMAZON_PAY: "Amazon Pay", PAYTM_UPI: "Paytm UPI", CRED_UPI: "CRED UPI", JUPITER_UPI: "Jupiter UPI",
  PHONEPE: "PhonePe", MOBIKWIK_UPI: "MobiKwik UPI", TIMES_PRIME: "Times Prime", PAYBACK: "PAYBACK",
};

const words = (s: string) =>
  s.toLowerCase().replace(/[_|]+/g, " ").replace(/\b\p{L}/gu, (c) => c.toUpperCase());

export const bankName = (bank: string): string => BANK_NAME[bankKey(bank)] ?? words(bank);

/** "ICICI|Rubyx" → "ICICI Rubyx", "HDFC|*" → "Any HDFC card", "PAYTM_UPI" → "Paytm UPI". */
export function providerLabel(provider: string): string {
  const [bank, product] = provider.split("|");
  if (product === undefined) return APP_NAME[provider] ?? words(provider);
  if (product === "*") return `Any ${bankName(bank)} card`;
  if (provider === "PVR|APP100") return "PVR app";
  return `${bankName(bank)} ${product}`;
}

/** The instrument as it reads after "pay with": "your ICICI Rubyx card", "Paytm UPI". */
export function payLabel(provider: string): string {
  const [bank, product] = provider.split("|");
  if (product === undefined) return providerLabel(provider);
  const card = product === "*" ? `${bankName(bank)} card` : `${bankName(bank)} ${product}`;
  return `your ${card}${/card/i.test(card) ? "" : " card"}`;
}

export const CHANNEL_NAME: Record<string, string> = {
  BMS: "BookMyShow", DISTRICT: "District", PVR_DIRECT: "PVR", PVR_COUNTER: "PVR counter", CHAIN_SITE: "the cinema's own site", CINEPOLIS: "Cinepolis",
};

/** "XTRA LEGROOM" → "Xtra Legroom". Mixed-case input is left alone. */
export function titleCase(s: string): string {
  if (s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/(^|[\s(\-/&])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase())
    .replace(/\b(Pvr|Inox|Imax|Vip|Vvip|Nsp|Mgf|Dlf|Edm|Ecx|Tgip|M2k)\b/g, (w) => w.toUpperCase());
}

const INTERNAL = /(vouId|discAppPer|bms msl|^venue |^card: |BIN-gated)/i;

/** Offer notes mix facts for people with scraper bookkeeping; keep the former. */
export function humanNote(notes: string | null): string | null {
  if (!notes) return null;
  const kept = notes
    .split(/\s*(?:·|;)\s*/)
    .filter((p) => p && !INTERNAL.test(p))
    .map((p) =>
      p.replace(/\bMOV\s*(₹[\d,]+)/g, "minimum ticket value $1").replace(/\bFnB\b/g, "food and drinks")
        .replace(/\bTP\b/g, "Times Prime").replace(/UPI\/LITE/g, "UPI or UPI Lite").replace(/\s*—\s*/g, ", "),
    );
  return kept.length ? [...new Set(kept)].join("; ") : null;
}

/** The part of a gift-card listing's notes a buyer needs, from the deal's own fields. */
export function gcCaveats(d: { brand?: string; usageType: string; maxPerTxn: number | null; stackingNote: string | null }): string[] {
  const note = d.stackingNote ?? "";
  return [
    d.usageType === "ONE_TIME" ? "one-time voucher, so any leftover balance is lost" : null,
    d.usageType === "UNCLEAR"
      ? `${/^(PVR|INOX)$/.test(d.brand ?? "") ? "sources disagree on whether a leftover balance is kept" : "leftover balance is not stated"}, so buy the exact amount`
      : null,
    d.maxPerTxn === 1 ? "one voucher per booking" : null,
    /PVR-only/i.test(note) ? "some vouchers work at PVR screens only, not INOX" : null,
    /APP100/i.test(note) ? "cannot be combined with the APP100 code" : null,
    /not combinable/i.test(note) ? "the seller says it cannot be combined with other promotions" : null,
    /member-only|stock-limited/i.test(note) ? "members only, while stock lasts" : null,
  ].filter((x): x is string => !!x);
}

const VENDOR_NAME: Record<string, string> = {
  "GYFTR-HDFCSMARTBUY": "HDFC SmartBuy", GYFTR: "GyFTR", HUBBLE: "Hubble", DEALZY: "Dealzy", MAGICPIN: "magicpin",
  WOOHOO: "Woohoo", ZINGOY: "Zingoy", "16ARENA": "16Arena", AMAZON: "Amazon", CRED: "CRED",
};
export const vendorName = (v: string): string => VENDOR_NAME[v] ?? titleCase(v);

const BRAND_NAME: Record<string, string> = {
  PVR: "PVR", BMS: "BookMyShow", CINEPOLIS: "Cinepolis", INOX: "INOX", MOVIETIME: "MovieTime",
};
export const brandName = (b: string): string => BRAND_NAME[b] ?? titleCase(b);
