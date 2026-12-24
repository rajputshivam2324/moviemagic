// Small things shared by the two city fetchers.
import { BudgetSpent, SourceBlocked } from "@/ingest/source-fetch";

export interface FetchContext {
  deadline?: number; // unix ms
  written: () => Promise<void>; // usable data is now in the database
}

export interface FetchStats {
  units: number; // films asked about
  failedUnits: number;
  shows: number;
  priced: number;
}

export const newStats = (): FetchStats => ({ units: 0, failedUnits: 0, shows: 0, priced: 0 });

export class OutOfTime extends Error {}

export function checkDeadline(ctx: FetchContext): void {
  if (ctx.deadline && Date.now() > ctx.deadline) throw new OutOfTime("out of time");
}

/** A few broken films are tolerable; more than one in five is a failed fetch. */
export function tooManyFailed(results: PromiseSettledResult<unknown>[], what: string, stats: FetchStats): void {
  const bad = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
  stats.failedUnits = bad.length;
  const stop = bad.find((r) => r.reason instanceof SourceBlocked || r.reason instanceof BudgetSpent);
  if (stop) throw stop.reason;
  if (bad.length > results.length / 5)
    throw new Error(`${bad.length} of ${results.length} ${what} failed: ${bad[0].reason instanceof Error ? bad[0].reason.message : bad[0].reason}`);
}

// A small in-process cache: film lists, and the slowly changing tables pages read.
const kept = new Map<string, { until: number; value: Promise<unknown> }>();
const MAX_KEPT = 500; // some keys carry visitor input (a city slug)

export function memo<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = kept.get(key);
  if (hit && hit.until > Date.now()) return hit.value as Promise<T>;
  if (kept.size >= MAX_KEPT) {
    for (const [k, v] of kept) if (v.until <= Date.now()) kept.delete(k);
    for (const k of kept.keys()) if (kept.size >= MAX_KEPT) kept.delete(k);
  }
  const value = load();
  kept.set(key, { until: Date.now() + ttlMs, value });
  value.catch(() => kept.delete(key));
  return value;
}

/** After a write, so this process reads its own writes. */
export function forget(prefix: string): void {
  for (const k of kept.keys()) if (k.startsWith(prefix)) kept.delete(k);
}
