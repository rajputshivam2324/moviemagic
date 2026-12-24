"use client";

// Everything the visitor compares with. City, day and seats live in the URL and
// are priced on the server; sort, format, time and name filter here.
import { startTransition, useCallback, useDeferredValue, useEffect, useMemo, useOptimistic, useRef, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import NumberFlow from "@number-flow/react";
import { ChevronDown, Minus, Plus, Search } from "lucide-react";
import { inr, timeIST } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { FilmData } from "@/lib/data/view-types";
import { FreshnessLine } from "@/components/show/freshness";
import { CinemaRow } from "./cinema-row";
import { DateStubs } from "./date-stubs";
import { cheapestShow, filterCinemas, payOn, SLOTS, SORTS, withinBudget, type Slot, type Sort } from "./filters";
import { unpackShows, type PackedShows } from "./payload";
import { RowSkeletons } from "./skeletons";
import s from "./film.module.css";

const MAX_SEATS = 8;
const subscribe = () => () => {};
// rows drawn on the server, then built ahead while the browser is idle (up to
// AHEAD), then added each time the end of the list comes near
const FIRST = 12;
const AHEAD = 36;
const STEP = 4;
// how far the list had grown, kept so that Back returns to the same place
let remembered = { key: "", n: 0 };

export function FilmBoard({
  film,
  packed,
  all,
  qty,
  initialSort,
  initialFormat,
  initialBudget,
}: {
  film: Pick<FilmData, "id" | "title" | "city" | "freshness" | "days" | "activeDay" | "formats">;
  packed: PackedShows;
  /** ?all=1: draw every row, for visitors without JavaScript */
  all: boolean;
  qty: number;
  initialSort: Sort;
  initialFormat: string;
  initialBudget: number | null;
}) {
  const router = useRouter();
  const cinemas = useMemo(() => unpackShows(packed), [packed]);
  const [pending, start] = useTransition();
  const day = film.activeDay;
  const [view, setView] = useOptimistic({ day, qty });
  const [sort, setSort] = useState<Sort>(initialSort);
  const [picked, setFormat] = useState(initialFormat);
  // a day without this format must not filter everything away
  const format = film.formats.includes(picked) ? picked : "";
  const [slot, setSlot] = useState<Slot>("any");
  const [query, setQuery] = useState("");
  // the most the visitor wants to pay for these seats
  const [budget, setBudget] = useState(initialBudget);
  const [draft, setDraft] = useState(initialBudget ? String(initialBudget) : "");
  const [gaveUp, setGaveUp] = useState<string | null>(null);
  const where = `${film.city.slug}|${day}`;
  const onGiveUp = useCallback(() => setGaveUp(where), [where]);
  const deferred = useDeferredValue(query);
  // false in server HTML and during hydration, so rolling digits never mismatch
  const live = useSyncExternalStore(subscribe, () => true, () => false);

  const matching = useMemo(
    () => filterCinemas(cinemas, { sort, format, slot, query: deferred }),
    [cinemas, sort, format, slot, deferred],
  );
  const rows = useMemo(
    () => (budget === null ? matching : filterCinemas(withinBudget(matching, budget), { sort, format, slot, query: deferred })),
    [matching, budget, sort, format, slot, deferred],
  );
  const showCount = rows.reduce((n, r) => n + r.shows.length, 0);
  const hidden = matching.reduce((n, r) => n + r.shows.length, 0) - showCount;
  const lowest = budget !== null && !rows.length ? cheapestShow(matching) : null;
  const filtered = !!(format || slot !== "any" || query);
  const loading = film.freshness.state === "loading" && !cinemas.length && gaveUp !== where;

  // filters and sort cover every cinema; only the drawing is staged
  const viewKey = [film.id, film.city.slug, day, sort, format, slot, deferred, budget].join("|");
  const [more, setMore] = useState(() => remembered);
  const extra = more.key === viewKey ? more.n : 0;
  const limit = all ? rows.length : FIRST + extra;
  const hasMore = rows.length > limit;
  const showMore = useCallback(() => {
    remembered = { key: viewKey, n: extra + STEP };
    startTransition(() => setMore(remembered));
  }, [viewKey, extra]);
  // building rows in the middle of a scroll drops frames, so get a few screens ahead first
  useEffect(() => {
    if (!hasMore || limit >= AHEAD) return;
    if (!("requestIdleCallback" in window)) {
      const id = setTimeout(showMore, 200);
      return () => clearTimeout(id);
    }
    const id = requestIdleCallback(showMore);
    return () => cancelIdleCallback(id);
  }, [showMore, hasMore, limit]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!end.current) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        io.disconnect();
        showMore();
      },
      { rootMargin: "0px 0px 2000px" },
    );
    io.observe(end.current);
    return () => io.disconnect();
  }, [showMore, hasMore]);

  const href = (next: { day?: string; qty?: number }) => {
    const p = new URLSearchParams({ city: film.city.slug });
    const d = next.day ?? view.day;
    if (d) p.set("day", d);
    p.set("qty", String(next.qty ?? view.qty));
    if (sort !== "cheapest") p.set("sort", sort);
    if (format) p.set("format", format);
    if (budget !== null) p.set("budget", String(budget));
    return `/movies/${film.id}?${p}`;
  };

  const go = (next: { day?: string; qty?: number }) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    const url = href(next);
    start(() => {
      setView({ day: next.day ?? view.day, qty: next.qty ?? view.qty });
      router.replace(url, { scroll: false });
    });
  };

  // keep sort and format shareable without asking the server again
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (sort === "cheapest") p.delete("sort");
    else p.set("sort", sort);
    if (picked) p.set("format", picked);
    else p.delete("format");
    if (budget !== null) p.set("budget", String(budget));
    else p.delete("budget");
    const next = `${window.location.pathname}${p.size ? `?${p}` : ""}`;
    if (next !== window.location.pathname + window.location.search) window.history.replaceState(null, "", next);
  }, [sort, picked, budget]);

  const applyBudget = (e: React.FormEvent) => {
    e.preventDefault();
    const value = Math.round(Number(draft.replace(/[,₹\s]/g, "")));
    const next = value >= 1 && value <= 100_000 ? value : null;
    setBudget(next);
    setDraft(next ? String(next) : "");
    (document.activeElement as HTMLElement | null)?.blur();
  };
  const noBudget = () => {
    setBudget(null);
    setDraft("");
  };
  const clear = () => {
    setFormat("");
    setSlot("any");
    setQuery("");
  };
  const otherDay = film.days.find((d) => d.key !== day && d.count > 0) ?? film.days.find((d) => d.key > (day ?? ""));
  const seat = (n: number) => Math.min(MAX_SEATS, Math.max(1, n));
  const step = (n: number, label: string, off: boolean, icon: React.ReactNode) => (
    <Link href={href({ qty: seat(n) })} onClick={go({ qty: seat(n) })} aria-label={label} aria-disabled={off} replace scroll={false} prefetch={false}>
      {icon}
    </Link>
  );

  return (
    <div className={s.board}>
      <div className={s.when}>
      {film.days.length > 0 && <DateStubs days={film.days} active={view.day} href={(d) => href({ day: d })} onPick={(d) => go({ day: d })} />}

      <FreshnessLine freshness={film.freshness} city={film.city.slug} film={film.id} day={day} hasData={cinemas.length > 0} onGiveUp={onGiveUp} />
      </div>

      {cinemas.length > 0 && (
        // a plain form, so the limit also works before the script arrives
        <form className={s.budget} action={`/movies/${film.id}`} onSubmit={applyBudget}>
          <input type="hidden" name="city" value={film.city.slug} />
          {day && <input type="hidden" name="day" value={day} />}
          <input type="hidden" name="qty" value={qty} />
          <label htmlFor="budget">
            My budget for {qty} {qty === 1 ? "seat" : "seats"}
          </label>
          <span className={s.money}>
            <span aria-hidden>₹</span>
            <input id="budget" name="budget" inputMode="numeric" autoComplete="off" enterKeyHint="done" placeholder="Any" value={draft} onChange={(e) => setDraft(e.target.value)} />
          </span>
          <button type="submit" className={s.emptyAction}>
            Show what fits
          </button>
          {budget !== null && (
            <button type="button" onClick={noBudget} className={s.clear}>
              Remove budget
            </button>
          )}
        </form>
      )}

      {cinemas.length > 0 && (
        <div className={s.toolbar}>
          <div className={s.stepper} role="group" aria-label="Number of seats">
            {step(view.qty - 1, "One seat fewer", view.qty <= 1, <Minus aria-hidden className="size-4" />)}
            <p aria-live="polite">
              {live ? <NumberFlow value={view.qty} /> : view.qty} {view.qty === 1 ? "seat" : "seats"}
            </p>
            {step(view.qty + 1, "One seat more", view.qty >= MAX_SEATS, <Plus aria-hidden className="size-4" />)}
          </div>

          <fieldset className={s.sorts}>
            <legend className="sr-only">Sort cinemas by</legend>
            {SORTS.map((o) => (
              <label key={o.id}>
                <input type="radio" name="sort" value={o.id} checked={sort === o.id} onChange={() => setSort(o.id)} className="sr-only" />
                <span>{o.label}</span>
              </label>
            ))}
          </fieldset>

          {film.formats.length > 0 && (
            <span className={s.select}>
              <select aria-label="Format" value={format} onChange={(e) => setFormat(e.target.value)}>
                <option value="">Any format</option>
                {film.formats.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden className="size-4" />
            </span>
          )}
          <span className={s.select}>
            <select aria-label="Time of day" value={slot} onChange={(e) => setSlot(e.target.value as Slot)}>
              {SLOTS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden className="size-4" />
          </span>
          <label className={s.search}>
            <Search aria-hidden className="size-4 shrink-0" />
            <span className="sr-only">Cinema name</span>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cinema or area" autoComplete="off" />
          </label>
        </div>
      )}

      {cinemas.length > 0 && (
        <p className={s.count} role="status">
          {rows.length} {rows.length === 1 ? "cinema" : "cinemas"}, {showCount.toLocaleString("en-IN")} {showCount === 1 ? "show" : "shows"}
          {budget !== null && rows.length > 0 ? ` at ${inr(budget)} or less` : ""} for {qty} {qty === 1 ? "seat" : "seats"} in the cheapest class. &ldquo;About&rdquo; means an estimate.
          {pending && " Updating prices."}
          {budget !== null && rows.length > 0 && hidden > 0 && (
            <>
              {" "}
              {hidden.toLocaleString("en-IN")} other {hidden === 1 ? "show costs" : "shows cost"} more or {hidden === 1 ? "has" : "have"} no price yet.
              <button type="button" onClick={noBudget} className={s.clear}>
                Show them
              </button>
            </>
          )}
          {filtered && (
            <button type="button" onClick={clear} className={s.clear}>
              Clear filters
            </button>
          )}
        </p>
      )}

      {rows.length ? (
        <div>
          <ul className={cn(s.sheet, "torn", pending && s.pending)} aria-busy={pending}>
            {rows.slice(0, limit).map((row, i) => (
              <CinemaRow key={row.cinema.cinemaId} row={row} qty={qty} budget={budget} live={live && i < 6} />
            ))}
          </ul>
          {hasMore && (
            <>
              <div ref={end} data-more className={s.more}>
                <button type="button" onClick={showMore} className={s.emptyQuiet}>
                  Show more cinemas ({(rows.length - limit).toLocaleString("en-IN")} left)
                </button>
              </div>
              <noscript>
                <style>{`[data-more] { display: none !important }`}</style>
                <p className={s.more}>
                  <a href={`${href({})}&all=1`} className={s.emptyQuiet}>
                    Show all {rows.length} cinemas
                  </a>
                </p>
              </noscript>
            </>
          )}
        </div>
      ) : loading || (pending && !cinemas.length) ? (
        <RowSkeletons label={`Getting shows in ${film.city.name}`} />
      ) : budget !== null && matching.length ? (
        <div className={s.empty}>
          <h2 className="type-title text-3xl">
            Nothing is {inr(budget)} or less for {qty} {qty === 1 ? "seat" : "seats"}
          </h2>
          {lowest ? (
            <p className="text-lg font-semibold">
              The cheapest we found is {lowest.show.estimated ? "about " : ""}
              {inr(payOn(lowest.show)!)}: {timeIST(lowest.show.startsAt)} at {lowest.cinema}.
            </p>
          ) : (
            <p>None of these shows has a price yet.</p>
          )}
          <div className="flex flex-wrap gap-3">
            {lowest && (
              <Link href={`/shows/${lowest.show.showId}?qty=${qty}&budget=${budget}`} prefetch={false} className={s.emptyAction}>
                See the {inr(payOn(lowest.show)!)} show
              </Link>
            )}
            <button type="button" onClick={noBudget} className={s.emptyQuiet}>
              Show all shows
            </button>
          </div>
        </div>
      ) : cinemas.length ? (
        <div className={s.empty}>
          <h2 className="type-title text-3xl">No shows match those filters</h2>
          <p>Try another format, time or cinema name.</p>
          <button type="button" onClick={clear} className={s.emptyAction}>
            Clear filters
          </button>
        </div>
      ) : (
        <div className={cn(s.empty, pending && s.pending)}>
          <h2 className="type-title text-3xl">
            {film.freshness.state === "failed" || gaveUp === where ? `We could not get shows in ${film.city.name}` : film.freshness.state === "old" && !film.freshness.checkedAt
                ? `We have not collected ${film.city.name} shows for this day yet`
                : `No shows listed in ${film.city.name} for this day`}
          </h2>
          <p>Shows that have already started are left out. You can also pick another city at the top of the page.</p>
          <div className="flex flex-wrap gap-3">
            {otherDay && (
              <Link href={href({ day: otherDay.key })} onClick={go({ day: otherDay.key })} className={s.emptyAction}>
                See {otherDay.label}
              </Link>
            )}
            <Link href="/" className={otherDay ? s.emptyQuiet : s.emptyAction}>
              Other films in {film.city.name}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
