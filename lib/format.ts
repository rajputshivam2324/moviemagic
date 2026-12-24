export const inr = (n: number): string => `₹${Math.round(n).toLocaleString("en-IN")}`;

// Built once: constructing a formatter is slow and these run per showtime.
const CLOCK = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
const DAY = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

export const timeIST = (ms: number): string => CLOCK.format(ms).toUpperCase();

export const dateIST = (ms: number): string => DAY.format(ms);

// "yyyy-mm-dd" in India; plain arithmetic because it runs once per listing
export const dayKeyIST = (ms: number): string => new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 10);

export const CHANNEL_LABEL: Record<string, string> = {
  BMS: "BookMyShow",
  DISTRICT: "District",
  PVR_DIRECT: "PVR",
  PVR_COUNTER: "PVR counter",
  CHAIN_SITE: "Cinema site",
};

export const CHANNEL_STYLE: Record<string, string> = {
  BMS: "bg-[#E63946]/10 text-[#B02833] border-[#E63946]/20",
  DISTRICT: "bg-[#FFB703]/20 text-[#8a5a00] border-[#FFB703]/40",
  PVR_DIRECT: "bg-[#2B1B0E]/10 text-[#2B1B0E] border-[#2B1B0E]/20",
  CHAIN_SITE: "bg-muted text-muted-foreground border-border",
};

/* The scraped `format` field mixes real presentation formats with screen-brand
 * names and screen-maintenance labels ("RENOVATED", "NEW AUDI"). Only tags a
 * moviegoer actually books by survive to the UI. */
const FORMAT_MAP: Array<[RegExp, string | ((m: string) => string)]> = [
  [/^IMAX( 2D| 3D)?$/i, (m) => m.toUpperCase()],
  [/^4DX(-2D)?$/i, "4DX"],
  [/^MX4D$/i, "MX4D"],
  [/^(ICE|ICE 3D)$/i, (m) => m.toUpperCase()],
  [/^PXL$/i, "PXL"],
  [/^ONYX$/i, "ONYX"],
  [/^(SCREEN ?-?X|3D SCREEN ?-?X)$/i, "SCREEN X"],
  [/^4K LASER ATMOS$/i, "4K LASER ATMOS"],
  [/^DOLBY 7\.1( \(2K PROJECTOR)?$/i, "DOLBY 7.1"],
  [/^DOLBY ATMOS$/i, "ATMOS"],
  [/^(2D|3D)$/i, (m) => m.toUpperCase()],
  [/^DIRECTORS? CUT$/i, "DIRECTOR'S CUT"],
];

export function formatTag(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const f = raw.trim().replace(/\s*\(.*$/, "").trim();
  if (!f) return null;
  for (const [re, out] of FORMAT_MAP) {
    if (re.test(f)) return typeof out === "function" ? (out as (m: string) => string)(f) : out;
  }
  return null;
}

const IST_MS = 5.5 * 3_600_000;
/** Weekday in India, 0 = Sunday, whatever timezone the server runs in. */
export const weekdayIST = (ms: number): number => new Date(ms + IST_MS).getUTCDay();

/** "yyyy-mm-dd" for today + n days in India. */
export const dayIST = (n = 0, now = Date.now()): string => new Date(now + IST_MS + n * 86_400_000).toISOString().slice(0, 10);

/** The days we will ever show or fetch: today and the six after it. */
export const bookableDays = (now = Date.now()): string[] => Array.from({ length: 7 }, (_, i) => dayIST(i, now));

/** Unix ms at 00:00 IST of a "yyyy-mm-dd" day. */
export const dayStartIST = (day: string): number => Date.parse(`${day}T00:00:00+05:30`);
