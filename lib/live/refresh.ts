// The one owner of live fetching: stale-while-revalidate with the database as
// the cache. A lock row per source/city/day means concurrent visitors, cron and
// other processes never fetch the same thing twice.
import { after } from "next/server";
import { bookableDays } from "@/lib/format";
import { getCityRow, type CityRow } from "@/lib/data/cities";
import { blockSource, claim, extendLock, markShows, readStates, release, stateKey, summarise, unavailableSources, unlock, TTL_MS, type StateRow } from "./state";
import { BudgetSpent, SourceBlocked } from "@/ingest/source-fetch";
import { newStats, OutOfTime, type FetchContext, type FetchStats } from "./context";
import { fetchDistrictCity } from "./district-city";
import { mayAskDistrict } from "./host";
import type { Freshness } from "@/lib/data/view-types";

const HEARTBEAT_MS = 30_000;
// a visitor's fetch must finish inside the function it runs after (maxDuration 300 s)
const BACKGROUND_MS = 270_000;
const MAX_BACKGROUND = 4; // visitor-triggered fetches at once, per process
let background = 0;

/** A city District cannot place on a map cannot be fetched. */
const fetchable = (city: CityRow | null): city is CityRow => !!city?.districtKey && city.lat != null;

export interface RunResult extends FetchStats {
  city: string;
  day: string;
  ok: boolean;
  ms: number;
  firstDataMs: number | null;
  error?: string;
  stoppedForBudget?: boolean; // not a failure: the next run carries on
  outOfTime?: boolean; // the deadline came first
}

async function run(city: CityRow, day: string, owner: string, deadline?: number): Promise<RunResult> {
  const key = stateKey(city.slug, day);
  const started = Date.now();
  const stats = newStats();
  let firstDataMs: number | null = null;
  const ctx: FetchContext = {
    deadline,
    written: async () => {
      if (firstDataMs != null) return;
      firstDataMs = Date.now() - started;
      await markShows(key);
    },
  };
  const beat = setInterval(() => void extendLock(key, owner).catch(() => {}), HEARTBEAT_MS);
  const done = (ok: boolean, error?: string): RunResult => ({ city: city.slug, day, ok, ms: Date.now() - started, firstDataMs, error, ...stats });
  try {
    await fetchDistrictCity(city, day, ctx, stats);
    await release(key, owner);
    return done(true);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    if (e instanceof BudgetSpent) {
      await unlock(key, owner);
      return { ...done(true), stoppedForBudget: true };
    }
    if (e instanceof OutOfTime) {
      await unlock(key, owner);
      return { ...done(false, error), outOfTime: true };
    } else {
      console.error(`[live] ${key} failed: ${error}`);
      if (e instanceof SourceBlocked) await blockSource("district", error);
      await release(key, owner, error); // old data stays
    }
    return done(false, error);
  } finally {
    clearInterval(beat);
  }
}

// on a host that only reads, prices this recent are normal: the collector comes
// round every few hours
const SAVED_MS = 3 * 3_600_000;

/** Fetch now and wait (cron and CLI). Null when fresh, already being fetched or not fetchable. */
export async function refreshNow(
  citySlug: string, day: string, opts: { force?: boolean; deadline?: number; maxAgeMs?: number } = {},
): Promise<RunResult | null> {
  const city = await getCityRow(citySlug);
  if (!mayAskDistrict() || !fetchable(city) || !bookableDays().includes(day)) return null;
  const owner = await claim(stateKey(city.slug, day), opts);
  return owner ? run(city, day, owner, opts.deadline) : null;
}

/** Read only: how current our data is for these days. */
export async function freshness(citySlug: string, days: string[], known?: Map<string, StateRow>): Promise<Freshness> {
  const city = await getCityRow(citySlug);
  const allowed = new Set(bookableDays());
  const wanted = days.filter((d) => allowed.has(d));
  if (!city || !wanted.length) return { state: "fresh", checkedAt: null };
  if (!mayAskDistrict()) return saved(known ?? (await readStates(wanted.map((day) => stateKey(city.slug, day)))));
  if (!fetchable(city)) return { state: "failed", checkedAt: null };
  const keys = wanted.map((day) => stateKey(city.slug, day));
  const states = known ?? (await readStates(keys));
  const now = Date.now();
  const recent = (row?: StateRow) => row?.okAt != null && now - row.okAt < TTL_MS;
  // if nobody will ask District, stale data cannot improve: say "failed", never "loading" for ever
  const idle = !keys.every((key) => recent(states.get(key))) && (await unavailableSources()).has("district");
  return summarise(
    keys.map((key): StateRow | undefined => {
      const row = states.get(key);
      if (!idle || recent(row)) return row;
      return { key, lockedUntil: 0, owner: null, showsAt: row?.showsAt ?? null, okAt: row?.okAt ?? null, failedAt: now, failures: 1, lastError: "not being asked" };
    }),
    now,
  );
}

/** Nobody here will fetch, so there is nothing to wait for and nothing failed:
 *  only how old the collected data is. */
function saved(states: Map<string, StateRow>): Freshness {
  const stamps = [...states.values()].map((r) => r.okAt ?? r.showsAt).filter((t): t is number => t != null);
  const checkedAt = stamps.length ? Math.min(...stamps) : null;
  return { state: checkedAt != null && Date.now() - checkedAt < SAVED_MS ? "fresh" : "old", checkedAt };
}

/** Read only: which of these days have never had data written. */
export async function neverFetched(citySlug: string, days: string[]): Promise<Set<string>> {
  const city = await getCityRow(citySlug);
  if (!fetchable(city)) return new Set(city ? days : []);
  const states = await readStates(days.map((day) => stateKey(city.slug, day)));
  return new Set(
    days.filter((day) => {
      const row = states.get(stateKey(city.slug, day));
      return row?.okAt == null && row?.showsAt == null;
    }),
  );
}

function inBackground(work: () => Promise<unknown>): void {
  try {
    after(work); // keep serving; finish once the response has gone
  } catch {
    void work(); // no request to wait for (scripts)
  }
}

/** For requests: never waits for District. Starts a background fetch for
 *  anything missing or too old and says how current we are.
 *  Only known cities and today..+6 are ever fetched. */
export async function ensureFresh(citySlug: string, ...days: string[]): Promise<Freshness> {
  const city = await getCityRow(citySlug);
  const allowed = new Set(bookableDays());
  if (!fetchable(city) || !mayAskDistrict()) return freshness(citySlug, days);
  const wanted = days.filter((d) => allowed.has(d));
  const states = await readStates(wanted.map((day) => stateKey(city.slug, day)));
  let claimed = false;
  for (const day of wanted) {
    if (background >= MAX_BACKGROUND) break; // the next poll picks it up
    const row = states.get(stateKey(city.slug, day));
    // claim would refuse a running or recent fetch anyway: spare the round trips
    if (row && (row.lockedUntil > Date.now() || (row.okAt != null && Date.now() - row.okAt < TTL_MS))) continue;
    const owner = await claim(stateKey(city.slug, day));
    if (!owner) continue;
    claimed = true;
    background++;
    inBackground(() => run(city, day, owner, Date.now() + BACKGROUND_MS).finally(() => background--));
  }
  return freshness(citySlug, days, claimed ? undefined : states);
}
