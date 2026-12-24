"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { RotateCw } from "lucide-react";
import type { Freshness } from "@/lib/data/view-types";

const POLL_MS = 4000;
const GIVE_UP_MS = 120_000;

export function ago(ms: number, now: number): string {
  const min = Math.floor((now - ms) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} ${h === 1 ? "hour" : "hours"} ago`;
  const d = Math.floor(h / 24);
  return `${d} ${d === 1 ? "day" : "days"} ago`;
}

/** While the server is fetching, ask every few seconds whether it has finished,
 *  then reload the page data once so the prices roll to their new values. */
function usePoll(slug: string, state: Freshness["state"]) {
  const router = useRouter();
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    setGaveUp(false);
    if (state !== "refreshing" && state !== "loading") return;
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const poll = async () => {
      if (stopped) return;
      if (Date.now() - started > GIVE_UP_MS) return setGaveUp(true);
      if (!document.hidden) {
        try {
          const res = await fetch(`/api/freshness?city=${encodeURIComponent(slug)}`, { cache: "no-store" });
          if (res.ok) {
            const body = await res.json();
            const next: string | undefined = body?.state ?? body?.freshness?.state;
            if (!stopped && next && next !== "refreshing" && next !== "loading") return router.refresh();
          }
        } catch {
          // offline for a moment; try again on the next tick
        }
      }
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [slug, state, router]);
  return gaveUp;
}

export function RetryButton({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => start(() => router.refresh())}
      className={
        compact
          ? "-my-3 inline-flex h-11 items-center gap-1.5 font-bold underline decoration-dotted decoration-[3px] underline-offset-4 disabled:opacity-60"
          : "inline-flex h-11 items-center gap-2 rounded-md border-2 border-current px-4 font-semibold disabled:opacity-60"
      }
    >
      <RotateCw aria-hidden className={`size-4 ${pending ? "animate-spin" : ""}`} />
      {pending ? "Trying again" : "Try again"}
    </button>
  );
}

export function FreshnessLine({
  slug,
  cityName,
  freshness,
  className,
}: {
  slug: string;
  cityName: string;
  freshness: Freshness;
  className?: string;
}) {
  const gaveUp = usePoll(slug, freshness.state);
  // the age depends on the visitor's clock, so it is only written after hydration
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [freshness.checkedAt]);

  const checked = freshness.checkedAt && now ? `Prices checked ${ago(freshness.checkedAt, now)}.` : "";
  const text =
    freshness.state === "failed"
      ? `Could not refresh. ${checked}`
      : freshness.state === "old"
        ? freshness.checkedAt
          ? `${checked} They may have changed since.`
          : `We have not collected ${cityName} yet.`
        : freshness.state === "loading"
        ? gaveUp
          ? `Still waiting on ${cityName}.`
          : `Getting today's shows for ${cityName}.`
        : freshness.state === "refreshing" && !gaveUp
          ? `${checked} Checking again now.`
          : checked;

  return (
    <div className={`flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold ${className ?? ""}`}>
      <p role="status">{text}</p>
      {(freshness.state === "failed" || gaveUp) && <RetryButton compact />}
    </div>
  );
}
