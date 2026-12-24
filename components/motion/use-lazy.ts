"use client";

import { useCallback, useState } from "react";

const cache = new Map<string, unknown>();

/** JSON fetched when first asked for (on hover, focus or open), then kept. */
export function useLazy<T>(url: string) {
  const [, redraw] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const load = useCallback(() => {
    if (cache.has(url)) return;
    cache.set(url, null); // in flight
    setFailed(null);
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((body) => {
        cache.set(url, body);
        redraw((n) => n + 1);
      })
      .catch(() => {
        cache.delete(url);
        setFailed(url);
      });
  }, [url]);
  return { data: (cache.get(url) as T | null | undefined) ?? null, failed: failed === url, load };
}
