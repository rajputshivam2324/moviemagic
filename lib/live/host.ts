// Which processes may ask District. The hosted site never does: it shows what the
// collector (a scheduled job elsewhere) stored. No proxy, no relay.
export const mayAskDistrict = (): boolean => !process.env.VERCEL && process.env.LIVE_FETCH?.toLowerCase() !== "off";
