// An offer is confirmed only when we read it from whoever grants it: the bank,
// the card network, the payment app or the platform itself. Coupon sites and
// news stories are reports, however recent. Pure, client-safe.
const OFFICIAL = [
  // platforms
  "pvrcinemas.com", "district.in", "bookmyshow.com", "cinepolisindia.com", "movietimecinemas.com", "timesprime.com",
  // banks, card networks, payment apps
  "icici.bank.in", "icicibank.com", "idfcfirst.bank.in", "idfcfirstbank.com", "hdfc.bank.in", "hdfcbank.com",
  "axis.bank.in", "axisbank.com", "sbicard.com", "kotak.bank.in", "kotak.com", "hsbc.co.in", "au.bank.in", "aubank.in",
  "rbl.bank.in", "rblbank.com", "yes.bank.in", "yesbank.in", "indusind.bank.in", "indusind.com", "federal.bank.in",
  "bobcard.co.in", "idbi.bank.in", "pnb.bank.in", "americanexpress.com", "visa.co.in", "paytm.com", "phonepe.com",
  "amazon.in", "mobikwik.com", "cred.club",
];

export function isConfirmed(o: { sourceUrl: string | null; validTill: number | null }, now = Date.now()): boolean {
  if (o.validTill != null && o.validTill < now) return false;
  let host: string;
  try {
    host = new URL(o.sourceUrl ?? "").hostname;
  } catch {
    return false;
  }
  return OFFICIAL.some((d) => host === d || host.endsWith(`.${d}`));
}

// Visa's own page says only partner cinemas take part, and does not say which.
const PARTNER_CINEMAS_ONLY = /^Visa\|/;

/** May this offer set a headline price or a suggested route? Confirmed, and not
 *  limited to cinemas we cannot name. Everything else is only listed. */
export const mayLead = (o: { provider: string; sourceUrl: string | null; validTill: number | null }): boolean =>
  isConfirmed(o) && !PARTNER_CINEMAS_ONLY.test(o.provider);
