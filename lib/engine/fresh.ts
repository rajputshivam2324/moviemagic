// Gift-card discounts move daily; a listing we have not re-read in two weeks is
// not a price we can quote.
export const GC_MAX_AGE_MS = 14 * 86_400_000;
export const gcIsFresh = (fetchedAt: number, now = Date.now()): boolean => now - fetchedAt <= GC_MAX_AGE_MS;
