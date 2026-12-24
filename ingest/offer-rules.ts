// Who an offer is really for, and whether its value can be known. Shared by the
// PVR and BookMyShow feeds, which only give marketing text and T&C.
// The rule throughout: if we cannot tell, the offer is stored but not applied
// (the solver only uses status ACTIVE).
import { bankName } from "../lib/labels";

export type OfferStatus = "ACTIVE" | "UNPARSED" | "VARIABLE" | "NEW_USER" | "NOT_TICKETS" | "SCREEN_ONLY";

export interface Classified {
  kind: "BOGO" | "PERCENT" | "FLAT" | "CASHBACK" | "CASHBACK_PCT";
  value: number;
  cap: number | null;
  mov: number | null;
  minTickets: number;
  maxUsesPerMonth: number;
  daysOfWeek: number[] | null;
  provider: string;
  stackGroup: "BANK" | "WALLET" | "PROMO";
  excludes: string[] | null;
  code: string | null;
  status: OfferStatus;
}

export const plainText = (html: string): string =>
  html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

const APPS: Array<[RegExp, string]> = [
  [/jupiter/i, "JUPITER_UPI"],
  [/\bcred\s*(?:upi|pay|app)/i, "CRED_UPI"],
  [/mobikwik/i, "MOBIKWIK_UPI"],
  [/paytm/i, "PAYTM_UPI"],
  [/phone\s?pe/i, "PHONEPE"],
  [/amazon\s*pay/i, "AMAZON_PAY"],
  [/freecharge/i, "FREECHARGE"],
  [/airtel\s*(?:pay|money|thanks)/i, "AIRTEL_PAYMENTS"],
];

const num = (m: RegExpMatchArray | null): number | null => (m ? Number(m[1].replace(/,/g, "")) : null);
const RS = String.raw`(?:INR|Rs\.?|₹|\?)\s*`;

const minimumOrder = (t: string): number | null =>
  num(t.match(new RegExp(String.raw`(?:minimum\s+(?:order|transaction|spend|purchase|booking)(?:\s+(?:value|amount))?|\bMOV\b|transactions?\s+above)[^\d]{0,60}?${RS}(\d[\d,]*)`, "i"))) ??
  num(t.match(new RegExp(String.raw`${RS}(\d[\d,]*)\s*(?:\/-)?\s*or (?:more|above)`, "i")));

const capOf = (t: string): number | null =>
  num(t.match(new RegExp(String.raw`(?:maximum(?:\s+(?:cash ?back|discount))?(?:\s+is)?(?:\s+up ?to)?|max\.?\s*(?:cash ?back|discount)|up[- ]?to|cannot exceed|exceeds)\s*(?:of\s*)?${RS}(\d[\d,]*)`, "i")));

// words in a card offer's title that are not the card's name
const NOT_A_PRODUCT = new Set(
  ("bank banks credit debit card cards off on instant discount movie movies ticket tickets rs inr flat upto up to using with get buy one " +
    "enjoy bogo free and your offer offers a an the of for non cashback by at in").split(" "),
);

/** The named card an offer is limited to, or "*" for any card of the bank. */
function cardProduct(title: string, tnc: string, bank: string): string {
  const bankWords = new Set(`${bank} ${bankName(bank)}`.toLowerCase().split(/\s+/));
  const clean = (s: string) =>
    s.split(/[\s\-–—|:]+/)
      .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}+]+$/gu, ""))
      .filter((w) => w && !/\d/.test(w) && !NOT_A_PRODUCT.has(w.toLowerCase()) && !bankWords.has(w.toLowerCase()))
      .join(" ");
  const stated = tnc.match(/applicable (?:only )?to (?:all )?(.{3,60}?) (?:credit|debit) card (?:customers|holders) only/i);
  if (stated) return clean(stated[1]) || "*";
  const at = title.search(/\bcards?\b/i);
  return at < 0 ? "*" : clean(title.slice(0, at)) || "*";
}

export function classifyOffer(input: { title: string; tnc: string; bank?: string; cardTypes?: string }): Classified {
  const title = plainText(input.title);
  const tnc = plainText(input.tnc);
  // PVR files some bank offers under the card network; the title names the bank
  const bank = /^(rupay|visa|master ?card)$/i.test((input.bank ?? "").trim()) ? title.split(/\s+/).find((w) => /^[A-Z]{3,}$/.test(w)) ?? input.bank!.trim() : (input.bank ?? "").trim();
  const text = `${title}. ${tnc}`;
  const head = `${title}. ${tnc.slice(0, 400)}`;

  const flipkart = title.match(/flipkart\s+(axis|sbi)|(axis|sbi)(?:\s+bank)?\s+flipkart/i);
  const phonepeSbi = /phone\s?pe\s+sbi/i.test(title);
  const app = !bank && !flipkart && !phonepeSbi ? (APPS.find(([re]) => re.test(title)) ?? APPS.find(([re]) => re.test(tnc)))?.[1] : undefined;

  let provider = "PVR|*";
  let stackGroup: Classified["stackGroup"] = "PROMO";
  if (flipkart) [provider, stackGroup] = [`${bankName(flipkart[1] ?? flipkart[2])}|Flipkart`, "BANK"];
  else if (phonepeSbi) [provider, stackGroup] = ["SBI|PhonePe Select Black", "BANK"];
  else if (bank) [provider, stackGroup] = [`${bankName(bank)}|${cardProduct(title, tnc, bank)}`, "BANK"];
  else if (app) [provider, stackGroup] = [app, "WALLET"];

  const bogo = /buy\s*(?:1|one)(?:\s*ticket)?(?:\s*and)?\s*get\s*(?:1|one)|\bbogo\b|\bb1g1\b|\b1\s*\+\s*1\b/i.test(head);
  const isCashback = /cash ?back|\bCB\b/i.test(title) || (/cash ?back/i.test(head) && !/%\s*(?:off|discount)/i.test(head));
  const pct = num(title.match(/(\d{1,2})\s*%/)) ?? num(tnc.slice(0, 300).match(/(\d{1,2})\s*%\s*(?:off|cash ?back|discount)/i));
  const flat =
    num(title.match(/(?:flat|Rs\.?|₹|INR)\s*(\d[\d,]*)\s*(?:\/-)?\s*(?:instant\s*)?(?:off|discount|cash ?back)/i)) ??
    num(title.match(/(\d[\d,]*)\s*(?:off|cash ?back)/i)) ??
    num(title.match(new RegExp(String.raw`(?:flat|up ?to)\s*(?:${RS})?(\d[\d,]*)(?!\s*%)`, "i")));

  let kind: Classified["kind"] = "FLAT";
  let value = 0;
  let cap = capOf(text);
  let status: OfferStatus = "ACTIVE";

  if (bogo) {
    [kind, value] = ["BOGO", cap ?? 0];
    if (cap == null) status = "VARIABLE"; // how much the free ticket is worth is not published
  } else if (pct != null) {
    [kind, value] = [isCashback ? "CASHBACK_PCT" : "PERCENT", pct];
    if (cap == null && /up ?to\s*\d{1,2}\s*%/i.test(title)) status = "VARIABLE";
  } else if (flat != null) {
    [kind, value] = [isCashback ? "CASHBACK" : "FLAT", flat];
    cap = flat;
    if (/up ?to/i.test(title)) status = "VARIABLE";
  } else status = "UNPARSED";

  if (status === "ACTIVE" && (kind === "CASHBACK" || kind === "CASHBACK_PCT") && stackGroup !== "BANK") {
    // scratch cards, "assured" minimums and draws have no knowable value
    if (/up ?to|assured|lucky/i.test(title) || /scratch ?card|assured cash ?back|lucky draw/i.test(tnc)) status = "VARIABLE";
  }
  if (/reward points/i.test(tnc.slice(0, 120))) status = "VARIABLE";
  if (
    /\bnew\s+(?:\w+\s+)?users?\b|first[- ]?booking/i.test(title) ||
    (stackGroup !== "BANK" && /\bnew \w* ?users\b|their first|first[- ](?:ever|successful|time|app)\b|not used .{0,40}in (?:the )?last \d+ days/i.test(text))
  )
    status = "NEW_USER";
  const foodOnly = /F ?& ?B\b|food (?:and|&) bev/i.test(title) && !/ticket/i.test(title);
  if (foodOnly || /applicable on food (?:and|&) beverages?(?! *(?:and|or|&) *movie)/i.test(tnc)) status = "NOT_TICKETS";
  const screens = String.raw`\b(?:luxe|insignia|imax|4dx)\b`;
  if (new RegExp(screens, "i").test(title) || new RegExp(String.raw`\b(?:at select|only (?:at|on|for)) .{0,30}${screens}`, "i").test(text))
    status = "SCREEN_ONLY";

  const code = text.match(/(?:promo ?code|coupon code|use code)\s*[:\-]?\s*["']?([A-Z][A-Z0-9]{3,11})\b/)?.[1] ?? null;
  // an offer that needs neither a card nor an app is only usable if there is a code to type
  if (status === "ACTIVE" && stackGroup === "PROMO" && !code) status = "UNPARSED";

  const days = /saturday and sunday|weekends? only|only on weekends/i.test(text) ? [0, 6] : /tuesday/i.test(title) ? [2] : null;

  return {
    kind,
    value,
    cap,
    mov: minimumOrder(text),
    minTickets: bogo || /minimum (?:of )?(?:2|two) (?:movie )?tickets/i.test(text) ? 2 : 1,
    maxUsesPerMonth: /twice (?:a|per) (?:calendar )?month|used twice|twice per user per month/i.test(text) ? 2 : 1,
    daysOfWeek: days,
    provider,
    stackGroup,
    excludes: /cannot be (?:combined|clubbed) with any (?:other )?(?:on-?going )?offer/i.test(tnc) && stackGroup !== "PROMO" ? ["PROMO"] : null,
    code,
    status,
  };
}
