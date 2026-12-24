"use client";

// The hall. Every seat is a real button in a grid with one tab stop; arrows
// move between seats. It scrolls inside its own frame, never the page sideways.
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { inr } from "@/lib/format";
import type { SeatArea } from "@/lib/data/view-types";
import type { Hall, Seat as SeatData } from "./seats";
import s from "./seat-map.module.css";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

type State = "free" | "picked" | "taken";

const Seat = memo(function Seat({ seat, column, state, tabbable }: { seat: SeatData; column: number; state: State; tabbable: boolean }) {
  return (
    <div role="gridcell" className={s.cell} style={{ gridColumnStart: column }}>
      <button
        type="button"
        data-seat={seat.id}
        data-state={state}
        tabIndex={tabbable ? 0 : -1}
        aria-pressed={state === "taken" ? undefined : state === "picked"}
        aria-disabled={state === "taken" || undefined}
        aria-label={`Row ${seat.row} seat ${seat.number}, ${seat.area}, ${inr(seat.price)}, ${state}`}
        className={s.seat}
      >
        <span aria-hidden>{state === "taken" ? "×" : seat.number}</span>
      </button>
    </div>
  );
});

const ARROWS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];

/** The seat an arrow key leads to. */
function step(hall: Hall, from: SeatData, key: string): SeatData | undefined {
  const row = hall.rows[from.depth];
  const at = row.indexOf(from);
  if (key === "ArrowLeft") return row[at - 1];
  if (key === "ArrowRight") return row[at + 1];
  if (key === "Home") return row[0];
  if (key === "End") return row[row.length - 1];
  const by = key === "ArrowUp" ? -1 : 1;
  for (let d = from.depth + by; d >= 0 && d < hall.rows.length; d += by)
    if (hall.rows[d].length)
      return hall.rows[d].reduce((near, x) => (Math.abs(x.col - from.col) < Math.abs(near.col - from.col) ? x : near));
}

export const SeatMap = memo(function SeatMap({
  areas,
  hall,
  picked,
  centre,
  onToggle,
}: {
  areas: SeatArea[];
  hall: Hall;
  picked: string[];
  /** changes when the frame should scroll the picked seats into the middle */
  centre: number;
  onToggle: (id: string) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const chosen = new Set(picked);
  const all = hall.rows.flat();
  const tab = (cursor && hall.byId.has(cursor) ? cursor : null) ?? picked[0] ?? all.find((x) => x.free)?.id ?? all[0]?.id;

  useIsoLayoutEffect(() => {
    const box = frame.current;
    if (!box) return;
    const marks = [...box.querySelectorAll<HTMLElement>('[data-state="picked"]')];
    const targets = marks.length ? marks : [box.querySelector<HTMLElement>("[data-hall]")!];
    const rects = targets.map((m) => m.getBoundingClientRect());
    const outer = box.getBoundingClientRect();
    const x = (Math.min(...rects.map((r) => r.left)) + Math.max(...rects.map((r) => r.right))) / 2;
    const y = (Math.min(...rects.map((r) => r.top)) + Math.max(...rects.map((r) => r.bottom))) / 2;
    box.scrollLeft += x - outer.left - box.clientWidth / 2;
    box.scrollTop += y - outer.top - box.clientHeight / 2;
  }, [centre]);

  const click = (e: React.MouseEvent) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>("[data-seat]")?.dataset.seat;
    if (!id) return;
    setCursor(id);
    onToggle(id);
  };
  const keys = (e: React.KeyboardEvent) => {
    const id = (e.target as HTMLElement).dataset.seat;
    const from = id ? hall.byId.get(id) : undefined;
    if (!from || !ARROWS.includes(e.key)) return;
    e.preventDefault(); // the arrows belong to the grid, even at its edges
    const to = step(hall, from, e.key);
    if (!to) return;
    setCursor(to.id);
    frame.current?.querySelector<HTMLElement>(`[data-seat="${CSS.escape(to.id)}"]`)?.focus();
  };

  let depth = 0;
  return (
    <div
      ref={frame}
      className={s.frame}
      style={{ "--cols": hall.width, "--lines": hall.rows.length + areas.length } as React.CSSProperties}
    >
      <div className={s.inner} data-hall>
        <div role="grid" aria-label="Seat map. Arrow keys move between seats, Enter picks one." onClick={click} onKeyDown={keys}>
          {areas.map((area) => (
            <div role="rowgroup" key={area.name} aria-label={`${area.name}, ${inr(area.price)}, ${area.free} free`}>
              <p role="presentation" className={s.area}>
                <span>
                  {area.name} <b>{inr(area.price)}</b>
                  <em>{area.free ? `${area.free} of ${area.total} free` : "sold out"}</em>
                </span>
              </p>
              {area.rows.map((row) => {
                const seats = hall.rows[depth];
                const fromScreen = hall.rows.length - ++depth;
                return (
                  <div role="row" key={row.label} className={s.row} style={{ "--d": fromScreen } as React.CSSProperties}>
                    <span role="rowheader" className={s.label}>
                      {row.label}
                    </span>
                    {seats.map((seat) => (
                      <Seat
                        key={seat.id}
                        seat={seat}
                        column={seat.col - hall.first + 2}
                        state={!seat.free ? "taken" : chosen.has(seat.id) ? "picked" : "free"}
                        tabbable={seat.id === tab}
                      />
                    ))}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className={s.screen}>
          <svg aria-hidden viewBox="0 0 100 20" preserveAspectRatio="none">
            <path d="M1 3 Q50 27 99 3" />
          </svg>
          <p>Screen this way</p>
        </div>
      </div>
    </div>
  );
});
