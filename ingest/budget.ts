// An hourly request allowance per source, counted in the database so cron,
// visitors and other processes all draw on the same one.
import { AsyncLocalStorage } from "node:async_hooks";
import { inArray, lt, sql } from "drizzle-orm";
import { db, schema } from "../db/client";

export type SourceName = "pvr" | "district";

/** Part of every "refused us" key. A refusal is about the server that asked:
 *  Vercel being turned away says nothing about the collector. */
export const HOST_TAG = process.env.VERCEL ? "@vercel" : process.env.CLOUD_RUN_JOB || process.env.K_SERVICE ? "@gcp" : "";

// PVR: unknown real limit; it blocked us after roughly 300 requests in four minutes.
export const HOURLY_BUDGET: Record<SourceName, number> = { pvr: 100, district: 1200 };

/** Cron runs inside this may use only part of an hour, leaving the rest for visitors. */
export const budgetShare = new AsyncLocalStorage<number>();

export class BudgetSpent extends Error {
  constructor(public source: SourceName) {
    super(`${source}: this hour's request budget is used up`);
  }
}

const keyOf = (source: SourceName, now = Date.now()) => `${source}:${Math.floor(now / 3_600_000)}`;

// seat maps may take at most half of District's hour, so they cannot starve listings
export const SEATS_PER_HOUR = HOURLY_BUDGET.district / 2;

/** Count one against a counter, unless it is full. A single upsert, so
 *  processes cannot overdraw together. */
async function count(key: string, limit: number): Promise<boolean> {
  const [row] = await db
    .insert(schema.requestBudget)
    .values({ key, used: 1 })
    .onConflictDoUpdate({
      target: schema.requestBudget.key,
      set: { used: sql`${schema.requestBudget.used} + 1` },
      setWhere: lt(schema.requestBudget.used, limit),
    })
    .returning({ used: schema.requestBudget.used });
  return !!row;
}

/** Count one request, or refuse it (refusals are not counted). */
export async function takeRequest(source: SourceName, use?: "seats"): Promise<void> {
  if (use && !(await count(`${use}:${Math.floor(Date.now() / 3_600_000)}`, SEATS_PER_HOUR))) throw new BudgetSpent(source);
  const limit = Math.floor(HOURLY_BUDGET[source] * (budgetShare.getStore() ?? 1));
  if (!(await count(keyOf(source), limit))) throw new BudgetSpent(source);
}

/** Sources with nothing left this hour. */
export async function spentSources(): Promise<Set<SourceName>> {
  const sources: SourceName[] = ["pvr", "district"];
  const rows = await db.select().from(schema.requestBudget).where(inArray(schema.requestBudget.key, sources.map((s) => keyOf(s))));
  return new Set(sources.filter((s) => (rows.find((r) => r.key === keyOf(s))?.used ?? 0) >= HOURLY_BUDGET[s]));
}

/** The hour is in the key; yesterday's counters are no use. */
export async function deleteOldBudgets(): Promise<void> {
  const hour = Math.floor(Date.now() / 3_600_000);
  const rows = await db.select().from(schema.requestBudget);
  const old = rows.filter((r) => Number(r.key.split(":")[1]) < hour - 24).map((r) => r.key);
  if (old.length) await db.delete(schema.requestBudget).where(inArray(schema.requestBudget.key, old.slice(0, 400)));
}
