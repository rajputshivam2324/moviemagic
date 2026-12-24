"use client";

// The seat map. One request when the page opens, one per press of the button, and
// one on returning to a tab left for two minutes. Never polled: every request can
// cost one to the booking site. A saved map (collected earlier) is not re-asked.
import { useCallback, useEffect, useRef, useState } from "react";
import type { SeatMap, SeatMapResult } from "@/lib/data/view-types";

const STALE = 120_000;

export type Seats =
  | { status: "loading" }
  | { status: "ok"; map: SeatMap; saved: boolean }
  | { status: "unavailable"; reason: Extract<SeatMapResult, { state: "unavailable" }>["reason"] };

export function useSeats(showId: string) {
  const [seats, setSeats] = useState<Seats>({ status: "loading" });
  const [checking, setChecking] = useState(true);
  /** the last "check again" failed; the map on screen is the older one */
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const checkedAt = useRef(0);
  const saved = useRef(false);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setChecking(true);
    let result: SeatMapResult;
    try {
      const res = await fetch(`/api/seats/${showId}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      result = await res.json();
    } catch {
      result = { state: "unavailable", reason: "busy" };
    }
    busy.current = false;
    setChecking(false);
    checkedAt.current = result.state === "ok" ? result.map.checkedAt : Date.now();
    saved.current = result.state === "ok" ? !!result.saved : result.reason === "no-copy";
    const temporary = result.state === "unavailable" && result.reason === "busy";
    setSeats((current) => {
      if (result.state === "ok") return { status: "ok", map: result.map, saved: !!result.saved };
      // a hiccup does not take away a map we already have
      if (temporary && current.status === "ok") return current;
      return { status: "unavailable", reason: result.reason };
    });
    setFailed(temporary);
  }, [showId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const back = () => {
      if (!saved.current && document.visibilityState === "visible" && checkedAt.current && Date.now() - checkedAt.current > STALE) void refresh();
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [refresh]);

  return { seats, checking, failed, refresh };
}
