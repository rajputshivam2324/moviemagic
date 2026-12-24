"use client";

import { useEffect, useState } from "react";
import { ago } from "./freshness";

/** "Prices checked …" for whichever city is selected, read from the light
 *  freshness endpoint so the layout does not have to price the whole city. */
export function FooterNote({ slug, cityName }: { slug: string; cityName: string }) {
  const [text, setText] = useState(`Prices shown for ${cityName}.`);
  useEffect(() => {
    let live = true;
    setText(`Prices shown for ${cityName}.`);
    fetch(`/api/freshness?city=${encodeURIComponent(slug)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        const at: number | null = b?.checkedAt ?? b?.freshness?.checkedAt ?? null;
        if (live && at) setText(`${cityName} prices last checked ${ago(at, Date.now())}.`);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [slug, cityName]);
  return <p>{text}</p>;
}
