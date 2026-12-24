// Cache bookkeeping per source, city and day: who may fetch, and how old the data is.
import { and, inArray, isNull, lt, or, eq, gt } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { spentSources, type SourceName } from "@/ingest/budget";
import type { Freshness } from "@/lib/data/view-types";

export const TTL_MS = 20 * 60_000;
/** How long we stay away after the 1st, 2nd and later refusals. */
export const cooldownMs = (times: number) => [30, 120, 720][Math.min(Math.max(times, 1), 3) - 1] * 60_000;
export const LOCK_MS = 2 * 60_000; // a running fetch renews it; a dead one frees itself quickly

/** Shows come from District only. */
export const stateKey = (city: string, day: string) => `district:${city}:${day}`;

// PVR is still read for its offer list, so it can refuse us too. A refusal is about
// the server that asked: Vercel being turned away must not stop the home computer's cron.
const HOST = process.env.VERCEL ? "@vercel" : "";
const blockKey = (source: SourceName) => `${source}${HOST}:blocked`;

/** A source that turned us away is left alone by every process on this host: 30 minutes,
 *  then 2 hours, then 12 hours if it keeps happening within two days. */
export async function blockSource(source: SourceName, error: string): Promise<void> {
  const key = blockKey(source);
  const [row] = await db.select().from(schema.fetchState).where(eq(schema.fetchState.key, key));
  if (row && row.lockedUntil > Date.now()) return; // already noted
  const failures = row?.failedAt != null && Date.now() - row.failedAt < 48 * 3_600_000 ? row.failures + 1 : 1;
  const set = { lockedUntil: Date.now() + cooldownMs(failures), failedAt: Date.now(), failures, lastError: error.slice(0, 200) };
  await db.insert(schema.fetchState).values({ key, ...set }).onConflictDoUpdate({ target: schema.fetchState.key, set });
}

export async function blockedSources(): Promise<Set<SourceName>> {
  const rows = await db
    .select({ key: schema.fetchState.key })
    .from(schema.fetchState)
    .where(and(inArray(schema.fetchState.key, [blockKey("pvr"), blockKey("district")]), gt(schema.fetchState.lockedUntil, Date.now())));
  return new Set(rows.map((r) => r.key.split(/[@:]/)[0] as SourceName));
}

/** Sources nobody can ask right now: refusing us, or out of budget this hour. */
export async function unavailableSources(): Promise<Set<SourceName>> {
  const [blocked, spent] = await Promise.all([blockedSources(), spentSources()]);
  return new Set([...blocked, ...spent]);
}

/** Wait longer after each failure in a row: 2, 4, 8 … up to 30 minutes. */
export const backoffMs = (failures: number) => Math.min(30, 2 ** Math.min(failures, 5)) * 60_000;

export type StateRow = typeof schema.fetchState.$inferSelect;

/** The one rule for what a visitor is told, from the rows of the sources covering a city/day. */
export function summarise(rows: (StateRow | undefined)[], now = Date.now()): Freshness {
  const have = rows.filter((r): r is StateRow => !!r);
  const running = have.some((r) => r.lockedUntil > now);
  const stamps = have.map((r) => r.okAt ?? r.showsAt).filter((t): t is number => t != null);
  const checkedAt = stamps.length ? Math.min(...stamps) : null;
  if (running) return { state: checkedAt == null ? "loading" : "refreshing", checkedAt };
  if (have.some((r) => r.failedAt != null && r.failedAt > (r.okAt ?? 0))) return { state: "failed", checkedAt };
  const fresh = rows.length > 0 && rows.every((r) => r?.okAt != null && now - r.okAt < TTL_MS);
  if (fresh) return { state: "fresh", checkedAt };
  return { state: checkedAt == null ? "loading" : "refreshing", checkedAt };
}

export async function readStates(keys: string[]): Promise<Map<string, StateRow>> {
  if (!keys.length) return new Map();
  const rows = await db.select().from(schema.fetchState).where(inArray(schema.fetchState.key, keys));
  return new Map(rows.map((r) => [r.key, r]));
}

/** Atomically take the right to fetch. A single upsert, so two processes can
 *  never both win. Returns the owner token, or null if someone else is on it,
 *  the data is still fresh, or we are backing off after a failure. */
export async function claim(key: string, opts: { force?: boolean; maxAgeMs?: number } = {}): Promise<string | null> {
  const now = Date.now();
  const owner = crypto.randomUUID();
  const [unavailable, [before]] = await Promise.all([
    unavailableSources(),
    db.select().from(schema.fetchState).where(eq(schema.fetchState.key, key)),
  ]);
  if (unavailable.has("district")) return null; // force does not override this
  if (!opts.force && before?.failedAt != null && before.failedAt > (before.okAt ?? 0) && now - before.failedAt < backoffMs(before.failures))
    return null;
  const free = lt(schema.fetchState.lockedUntil, now);
  const stale = or(isNull(schema.fetchState.okAt), lt(schema.fetchState.okAt, now - (opts.maxAgeMs ?? TTL_MS)));
  const won = await db
    .insert(schema.fetchState)
    .values({ key, lockedUntil: now + LOCK_MS, owner })
    .onConflictDoUpdate({
      target: schema.fetchState.key,
      set: { lockedUntil: now + LOCK_MS, owner },
      setWhere: opts.force ? free : and(free, stale),
    })
    .returning({ key: schema.fetchState.key });
  return won.length ? owner : null;
}

export const extendLock = async (key: string, owner: string): Promise<void> => {
  await db
    .update(schema.fetchState)
    .set({ lockedUntil: Date.now() + LOCK_MS })
    .where(and(eq(schema.fetchState.key, key), eq(schema.fetchState.owner, owner)));
};

export async function markShows(key: string): Promise<void> {
  await db.update(schema.fetchState).set({ showsAt: Date.now() }).where(eq(schema.fetchState.key, key));
}

/** Give the lock back without judging the source (we ran out of time). */
export async function unlock(key: string, owner: string): Promise<void> {
  await db
    .update(schema.fetchState)
    .set({ lockedUntil: 0 })
    .where(and(eq(schema.fetchState.key, key), eq(schema.fetchState.owner, owner)));
}

/** Release the lock, recording success or failure. */
export async function release(key: string, owner: string, error?: string): Promise<void> {
  const [row] = await db.select().from(schema.fetchState).where(eq(schema.fetchState.key, key));
  if (row?.owner !== owner) return;
  const now = Date.now();
  await db
    .update(schema.fetchState)
    .set(
      error
        ? { lockedUntil: 0, failedAt: now, failures: row.failures + 1, lastError: error.slice(0, 200) }
        : { lockedUntil: 0, okAt: now, showsAt: now, failures: 0, failedAt: null, lastError: null },
    )
    .where(and(eq(schema.fetchState.key, key), eq(schema.fetchState.owner, owner)));
}
