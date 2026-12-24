"use client";

// How old the prices are. While the server is fetching live, poll quietly and
// refresh the page data once, which keeps filters and scroll where they are.
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Freshness } from "@/lib/data/view-types";
import { timeIST } from "@/lib/format";
import { cn } from "@/lib/utils";

const EVERY = 4_000;
const GIVE_UP = 120_000;
const subscribe = () => () => {};

function ago(ms: number, now: number) {
  const min = Math.floor((now - ms) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} ${h === 1 ? "hour" : "hours"} ago`;
  const d = Math.floor(h / 24);
  return `${d} ${d === 1 ? "day" : "days"} ago`;
}

export function FreshnessLine({
  freshness,
  city,
  film,
  day,
  warnAfter,
  hasData,
  onGiveUp,
  className,
}: {
  freshness: Freshness;
  city: string;
  film?: string;
  day?: string | null;
  /** say the price may have changed once the last check is older than this (ms) */
  warnAfter?: number;
  /** prices are already on screen, so a first fetch is only a re-check */
  hasData?: boolean;
  /** polling ran out without an answer */
  onGiveUp?: () => void;
  className?: string;
}) {
  const router = useRouter();
  const [retrying, start] = useTransition();
  const [polled, setPolled] = useState<{ from: Freshness; now: Freshness } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(0);
  const live = useSyncExternalStore(subscribe, () => true, () => false);
  const refreshedFor = useRef<string | null>(null);

  // a new server value always wins over an older poll result
  const current = polled && polled.from === freshness ? polled.now : freshness;
  const busy = current.state === "refreshing" || current.state === "loading";

  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, [current.checkedAt]);

  useEffect(() => {
    if (freshness.state !== "refreshing" && freshness.state !== "loading") return;
    const key = `${city}|${film ?? ""}|${day ?? ""}|${attempt}`;
    const began = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const poll = async () => {
      if (stopped) return;
      if (Date.now() - began > GIVE_UP) {
        onGiveUp?.();
        return setPolled({ from: freshness, now: { state: "failed", checkedAt: freshness.checkedAt } });
      }
      if (!document.hidden) {
        try {
          const q = new URLSearchParams({ city });
          if (film) q.set("film", film);
          if (day) q.set("day", day);
          const res = await fetch(`/api/freshness?${q}`, { cache: "no-store" });
          if (res.ok) {
            const body = await res.json();
            const next: Freshness = body.freshness ?? body;
            if (!stopped && (next.state === "fresh" || next.state === "failed")) {
              setPolled({ from: freshness, now: next });
              // with nothing on screen, a failure also needs the page to say so
              if ((next.state === "fresh" || !hasData) && refreshedFor.current !== key) {
                refreshedFor.current = key;
                start(() => router.refresh());
              }
              return;
            }
          }
        } catch {
          // offline for a moment: try again on the next tick
        }
      }
      timer = setTimeout(poll, EVERY);
    };
    timer = setTimeout(poll, EVERY);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [freshness, city, film, day, attempt, router, hasData, onGiveUp]);

  const retry = () => {
    setPolled(null);
    setAttempt((n) => n + 1);
    start(() => router.refresh());
  };

  const at = current.checkedAt;
  const age = at === null ? null : live && now ? ago(at, now) : `at ${timeIST(at)}`;
  const old = warnAfter && at !== null && live && now && now - at > warnAfter;

  let text: string;
  if (current.state === "loading" && !hasData) text = "Getting today's prices from the booking sites. This can take a minute.";
  else if (current.state === "failed") text = at === null ? (hasData ? "We could not check for newer prices." : "We could not get prices from the booking site.") : `We could not get new prices. These were checked ${age}.`;
  else if (current.state === "old") text = at === null ? "We have not collected these prices yet." : `Prices checked ${age}. Check them on the booking site before you pay.`;
  else if (busy) text = age === null ? "Checking prices now." : `Checking for newer prices. These were checked ${age}.`;
  else text = age === null ? "Prices not checked yet." : `Prices checked ${age}.`;

  return (
    <p className={cn("flex flex-wrap items-center gap-x-3 text-[0.9375rem] font-semibold", className)} role="status">
      <span className="inline-flex items-center gap-2">
        {(busy || retrying) && <span aria-hidden className="size-2.5 shrink-0 animate-pulse rounded-full bg-ink" />}
        <span>
          {text}
          {old && current.state !== "old" ? " The price may have changed since then." : ""}
        </span>
      </span>
      {current.state === "failed" && (
        <button type="button" onClick={retry} disabled={retrying} className="min-h-11 cursor-pointer underline underline-offset-4">
          {retrying ? "Trying again" : "Try again"}
        </button>
      )}
    </p>
  );
}
