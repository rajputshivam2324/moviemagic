// Which processes may ask District. The hosted site never does: it shows what the
// collector stored, and asks the collector for a seat map when a show is opened.
// The collector decides: it keeps the request budget and stops when District refuses.
/** The seat map service (deploy/gcp). Not a secret: it answers only to CRON_SECRET. */
export const COLLECTOR_URL = process.env.COLLECTOR_URL ?? "https://moviemagic-seat-maps-avs2ffqtbq-el.a.run.app";

export const mayAskDistrict = (): boolean => !process.env.VERCEL && process.env.LIVE_FETCH?.toLowerCase() !== "off";
