// Every request to a ticket seller goes through here: a few at a time, spaced
// out, counted against the hourly budget, with a timeout and two polite retries.
// If a source turns us away (403/429) we stop asking it altogether for a while.
import { takeRequest, BudgetSpent, type SourceName } from "./budget";
import { mayAskDistrict } from "../lib/live/host";

export { BudgetSpent, type SourceName } from "./budget";

const TIMEOUT_MS = 15_000;
const COOLDOWN_MS = 30 * 60_000;
const MAX_PARALLEL: Record<SourceName, number> = { pvr: 2, district: 3 };
// Minimum gap between requests from this process.
const GAP_MS: Record<SourceName, number> = { pvr: 2000, district: 300 };

export class SourceBlocked extends Error {
  constructor(public source: SourceName, detail: string) {
    super(`${source}: refusing our requests (${detail}); waiting before trying again`);
  }
}

const slots: Record<SourceName, { active: number; queue: (() => void)[]; nextAt: number; blockedUntil: number }> = {
  pvr: { active: 0, queue: [], nextAt: 0, blockedUntil: 0 },
  district: { active: 0, queue: [], nextAt: 0, blockedUntil: 0 },
};

async function inSlot<T>(source: SourceName, use: "seats" | undefined, fn: () => Promise<T>): Promise<T> {
  const s = slots[source];
  if (s.active >= MAX_PARALLEL[source]) await new Promise<void>((go) => s.queue.push(go));
  else s.active++;
  try {
    if (s.blockedUntil > Date.now()) throw new SourceBlocked(source, "cooling down");
    await takeRequest(source, use); // throws once the hour is used up
    const wait = Math.max(0, s.nextAt - Date.now());
    s.nextAt = Date.now() + wait + GAP_MS[source];
    if (wait) await new Promise((r) => setTimeout(r, wait));
    return await fn();
  } finally {
    const next = s.queue.shift();
    if (next) next(); // hand the slot straight over
    else s.active--;
  }
}

/** Response body as text. Throws after the retries are spent. */
export async function sourceFetch(source: SourceName, url: string, init: () => RequestInit, use?: "seats", attempts = 3): Promise<string> {
  // the last gate: whatever called, a host that only reads sends District nothing
  if (source === "district" && !mayAskDistrict()) throw new Error("district: this host does not fetch");
  let lastError = "";
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 600 * attempt));
    try {
      const out = await inSlot(source, use, async () => {
        const res = await fetch(url, { ...init(), signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
        return { status: res.status, body: await res.text() };
      });
      if (out.status >= 200 && out.status < 300) return out.body;
      lastError = `HTTP ${out.status}`;
      if (out.status === 403 || out.status === 429) {
        slots[source].blockedUntil = Date.now() + COOLDOWN_MS;
        throw new SourceBlocked(source, lastError);
      }
      if (out.status < 500) break; // our request is wrong; retrying will not help
    } catch (e) {
      if (e instanceof SourceBlocked || e instanceof BudgetSpent) throw e;
      lastError = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(`${source}: ${lastError} (${new URL(url).pathname})`);
}
