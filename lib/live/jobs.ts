// Scheduled work, shared by the CLI (npm run cron) and the HTTP route. Every
// job can be re-run: what is already fresh is skipped.
import { and, eq, lt } from "drizzle-orm";
import { db, schema, now } from "@/db/client";
import { bookableDays, dayIST } from "@/lib/format";
import { cityCinemas } from "@/lib/data/shows";
import { mergeCinemas } from "@/lib/data/cinema-names";
import { refreshCities, setCinemaCount } from "@/ingest/cities";
import { deleteEndedShows } from "@/ingest/persist";
import { refreshGcDeals } from "@/ingest/gc-deals";
import { scrapePvrOffers } from "@/ingest/pvr-offers";
import { POPULAR } from "./popular";
import { blockSource, blockedSources, unavailableSources } from "./state";
import { budgetShare, deleteOldBudgets } from "@/ingest/budget";
import { SourceBlocked } from "@/ingest/source-fetch";
import { refreshNow } from "./refresh";
import { LOCK_MS, extendLock, unlock } from "./state";
import { collectSeats, deleteOldSeatMaps } from "./seats";
import { mayAskDistrict } from "./host";

export const JOBS = ["shows", "offers", "nightly", "seats"] as const;
export type Job = (typeof JOBS)[number];
export const isJob = (s: string): s is Job => (JOBS as readonly string[]).includes(s);

const MINUTES: Record<Job, number> = { shows: 45, offers: 10, nightly: 120, seats: 4 };
const NOT_HERE = "skipped: this host does not fetch";

export interface JobResult {
  job: Job;
  ok: boolean;
  ms: number;
  summary: string;
}

interface Log {
  lines: string[];
  errors: string[];
  timeLimited: boolean; // over HTTP: running out of time is expected, the next run carries on
}

function outOfTime(log: Log, where: string): void {
  if (log.timeLimited) log.lines.push(`out of time at ${where}; the next run carries on`);
  else log.errors.push(`ran out of time at ${where}`);
}

const DISTRICT_CRON_AGE_MS = 3 * 3_600_000;
const CRON_SHARE = 0.7; // of each hour's budget; the rest is for visitors

async function refreshPopular(days: string[], deadline: number, log: Log): Promise<void> {
  if (!mayAskDistrict()) return void log.lines.push(`shows: ${NOT_HERE}`);
  for (const day of days)
    for (const city of POPULAR) {
      if (Date.now() >= deadline) return outOfTime(log, `${city.slug} ${day}`);
      if ((await unavailableSources()).has("district")) {
        log.lines.push(`${city.slug}:${day} skipped (District refusing us or budget used up)`);
        continue;
      }
      const r = await refreshNow(city.slug, day, { deadline, maxAgeMs: DISTRICT_CRON_AGE_MS });
      if (!r) continue; // fresh enough, or someone is on it
      log.lines.push(
        `${r.city}:${day} shows=${r.shows} priced=${r.priced} ${Math.round(r.ms / 1000)}s` +
          (r.stoppedForBudget ? " (budget used up, continues next hour)" : ""),
      );
      if (r.outOfTime && log.timeLimited) return outOfTime(log, `${city.slug} ${day}`);
      if (!r.ok) log.errors.push(`${r.city}:${day}: ${r.error}`);
      if (r.stoppedForBudget) return; // every later city would be refused too
    }
}

/** PVR is read once a day, for its offer list only, however often cron runs. */
async function pvrOffers(): Promise<string> {
  if ((await blockedSources()).has("pvr")) return "PVR is refusing our requests; skipped";
  const key = "pvr:offers";
  const [last] = await db.select().from(schema.fetchState).where(eq(schema.fetchState.key, key));
  if (last?.okAt && now() - last.okAt < 20 * 3_600_000) return "already asked today";
  // recorded before asking: a failed attempt is not repeated until tomorrow
  const okAt = now();
  await db.insert(schema.fetchState).values({ key, okAt }).onConflictDoUpdate({ target: schema.fetchState.key, set: { okAt } });
  const r = await scrapePvrOffers().catch(async (e) => {
    if (e instanceof SourceBlocked) await blockSource("pvr", e.message);
    throw e;
  });
  if (!r.ingested) throw new Error("feed gave nothing readable");
  return `read=${r.ingested} unreadable=${r.unparsed}`;
}

async function attempt(name: string, log: Log, work: () => Promise<string>): Promise<void> {
  try {
    log.lines.push(`${name}: ${await work()}`);
  } catch (e) {
    log.errors.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

const WORK: Record<Job, (deadline: number, log: Log) => Promise<void>> = {
  shows: (deadline, log) => refreshPopular([dayIST(0), dayIST(1)], deadline, log),

  offers: async (_deadline, log) => {
    await attempt("gift cards", log, async () => {
      const r = await refreshGcDeals();
      if (!r.updated) throw new Error("no listing could be read");
      return `updated=${r.updated} skipped=${r.skipped}`;
    });
    await attempt("pvr offers", log, pvrOffers);
  },

  seats: async (deadline, log) => {
    await attempt("seat maps", log, async () => (mayAskDistrict() ? await collectSeats(deadline) : NOT_HERE));
    await attempt("cleanup", log, async () => `maps of started shows removed=${await deleteOldSeatMaps()}`);
  },

  nightly: async (deadline, log) => {
    await attempt("cities", log, async () => {
      if (!mayAskDistrict()) return NOT_HERE;
      // at most a third of what is left, so a short run still reaches the shows
      const r = await refreshCities(Date.now() + Math.min(15 * 60_000, (deadline - Date.now()) / 3));
      return `total=${r.total} looked=${r.looked} pending=${r.pending} failed=${r.failed}`;
    });
    // films, posters and cinema lists come with each city's shows
    await refreshPopular(bookableDays(), deadline, log);
    for (const c of POPULAR)
      await attempt(`count ${c.slug}`, log, async () => {
        const n = new Set(mergeCinemas(await cityCinemas(c.slug)).values()).size;
        await setCinemaCount(c.slug, n);
        return String(n);
      });
    await attempt("cleanup", log, async () => {
      const shows = await deleteEndedShows();
      await deleteOldSeatMaps();
      await deleteOldBudgets();
      await db.delete(schema.fetchState).where(and(lt(schema.fetchState.lockedUntil, now()), lt(schema.fetchState.okAt, now() - 8 * 86_400_000)));
      await db.delete(schema.jobRuns).where(lt(schema.jobRuns.startedAt, now() - 30 * 86_400_000));
      return `ended shows removed=${shows}`;
    });
  },
};

/** One run of a job at a time, across processes. The lock is renewed while the
 *  run lives, so a run that was killed frees itself within two minutes. */
async function lockJob(job: Job): Promise<string | null> {
  const owner = crypto.randomUUID();
  const lock = { lockedUntil: now() + LOCK_MS, owner };
  const won = await db
    .insert(schema.fetchState)
    .values({ key: `job:${job}`, ...lock })
    .onConflictDoUpdate({ target: schema.fetchState.key, set: lock, setWhere: lt(schema.fetchState.lockedUntil, now()) })
    .returning({ key: schema.fetchState.key });
  return won.length ? owner : null;
}

/** `limitMs` is for hosts that kill long requests: the run stops cleanly by then. */
export async function runJob(job: Job, limitMs?: number): Promise<JobResult> {
  const startedAt = now();
  const limit = limitMs ?? MINUTES[job] * 60_000;
  const timeLimited = limitMs !== undefined;
  // under a limit, fetching stops early enough for the counting and clean-up after it
  const deadline = startedAt + limit - (timeLimited ? Math.min(45_000, limit / 5) : 0);
  const owner = await lockJob(job);
  if (!owner) return { job, ok: true, ms: 0, summary: "already running" };
  const beat = setInterval(() => void extendLock(`job:${job}`, owner).catch(() => {}), 30_000);
  try {
    // we hold the lock, so a row still marked running belongs to a run that died
    await db
      .update(schema.jobRuns)
      .set({ finishedAt: startedAt, ok: 0, summary: "stopped before it finished" })
      .where(and(eq(schema.jobRuns.job, job), eq(schema.jobRuns.ok, -1)));
    const [{ id }] = await db.insert(schema.jobRuns).values({ job, startedAt, ok: -1 }).returning({ id: schema.jobRuns.id });
    const log: Log = { lines: [], errors: [], timeLimited };
    try {
      await budgetShare.run(CRON_SHARE, () => WORK[job](deadline, log));
    } catch (e) {
      log.errors.push(e instanceof Error ? e.message : String(e));
    }
    const ok = log.errors.length === 0;
    const summary = [...log.errors.map((e) => `ERROR ${e}`), ...log.lines].join("\n").slice(0, 8000);
    await db.update(schema.jobRuns).set({ finishedAt: now(), ok: ok ? 1 : 0, summary }).where(eq(schema.jobRuns.id, id));
    return { job, ok, ms: now() - startedAt, summary };
  } finally {
    clearInterval(beat);
    await unlock(`job:${job}`, owner);
  }
}
