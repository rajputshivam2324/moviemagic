"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import type { FilmData } from "@/lib/data/view-types";
import s from "./film.module.css";

// built once: a new formatter on every render is what makes these slow
const formatter = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { ...opts, timeZone: "Asia/Kolkata" });
const WEEKDAY = formatter({ weekday: "short" });
const DAY = formatter({ day: "numeric" });
const MONTH = formatter({ month: "short" });
const part = (key: string, f: Intl.DateTimeFormat) => f.format(Date.parse(`${key}T12:00:00+05:30`));

/** The days, as a strip of tickets still joined at the perforation. */
export function DateStubs({
  days,
  active,
  href,
  onPick,
}: {
  days: FilmData["days"];
  active: string | null;
  href: (day: string) => string;
  onPick: (day: string) => (e: React.MouseEvent) => void;
}) {
  const nav = useRef<HTMLElement>(null);
  // bring the chosen day into view on narrow screens, without moving the page
  useEffect(() => {
    const el = nav.current;
    const on = el?.querySelector<HTMLElement>("[aria-current]");
    if (el && on) el.scrollLeft = on.offsetLeft - el.clientWidth / 2 + on.offsetWidth / 2;
  }, [active]);

  return (
    <nav aria-label="Day" className={s.stubs} ref={nav}>
      <ul>
        {days.map((d) => (
          <li key={d.key}>
            <Link href={href(d.key)} onClick={onPick(d.key)} aria-current={d.key === active ? "date" : undefined} replace scroll={false} prefetch={false}>
              <span>{part(d.key, WEEKDAY)}</span>
              <b>{part(d.key, DAY)}</b>
              <span>{part(d.key, MONTH)}</span>
              {d.count > 0 && (
                <span className="sr-only">
                  , {d.count} {d.count === 1 ? "show" : "shows"}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
