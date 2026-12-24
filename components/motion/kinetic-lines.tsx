"use client";

import { useEffect, useRef } from "react";

/* Makes the lines inside it behave like elastic type:
   1. each [data-kline] is set to the width axis that fills its box, within
      [data-min, data-max];
   2. on fine pointers, letters near the cursor swell while the rest of the line
      gives up exactly as much width, so the line never moves or wraps. */

type Letter = { el: HTMLElement; w: [number, number, number]; x: number; cur: number; to: number };
type Line = { el: HTMLElement; letters: Letter[]; rest: number; width: number; box: DOMRect };

const MIN = 75;
const MAX = 125;
const clamp = (v: number) => Math.min(MAX, Math.max(MIN, v));

/** advance of one letter at a width-axis value, piecewise linear between 75, 100, 125 */
const at = (w: Letter["w"], wdth: number) =>
  wdth <= 100 ? w[0] + ((w[1] - w[0]) * (wdth - 75)) / 25 : w[1] + ((w[2] - w[1]) * (wdth - 100)) / 25;

const total = (letters: Letter[], f: (i: number) => number) =>
  letters.reduce((sum, l, i) => sum + at(l.w, f(i)), 0);

function measure(el: HTMLElement): Letter[] {
  const spans = [...el.querySelectorAll<HTMLElement>(".kl")];
  const cs = getComputedStyle(spans[0]);
  const probe = document.createElement("span");
  probe.style.cssText = `position:absolute;visibility:hidden;white-space:pre;left:0;top:0;transition:none!important;font-family:${cs.fontFamily};font-size:100px;letter-spacing:-0.03em`;
  document.body.appendChild(probe);
  const px = parseFloat(cs.fontSize) / 100;
  const out = spans.map((s) => {
    probe.textContent = s.textContent;
    const w = [75, 100, 125].map((v) => {
      probe.style.fontVariationSettings = `"wdth" ${v}, "wght" 800`;
      return probe.getBoundingClientRect().width * px;
    }) as Letter["w"];
    return { el: s, w, x: 0, cur: 0, to: 0 };
  });
  probe.remove();
  return out;
}

export function KineticLines({ children, className }: { children: React.ReactNode; className?: string }) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = root.current!;
    const els = [...host.querySelectorAll<HTMLElement>("[data-kline]")];
    let lines: Line[] = [];
    let raf = 0;
    let dead = false;

    const fit = () => {
      if (dead) return;
      cancelAnimationFrame(raf);
      raf = 0;
      lines = els.map((el) => {
        el.querySelectorAll<HTMLElement>(".kl").forEach((s) => s.style.removeProperty("--wdth"));
        el.style.removeProperty("--wdth");
        const letters = measure(el);
        const target = el.clientWidth;
        let lo = Number(el.dataset.min ?? MIN);
        let hi = Number(el.dataset.max ?? MAX);
        for (let i = 0; i < 16; i++) {
          const mid = (lo + hi) / 2;
          if (total(letters, () => mid) > target) hi = mid;
          else lo = mid;
        }
        const rest = lo;
        el.style.setProperty("--wdth", rest.toFixed(2));
        for (const l of letters) l.cur = l.to = rest;
        return { el, letters, rest, width: total(letters, () => rest), box: el.getBoundingClientRect() };
      });
      remeasure();
    };

    const remeasure = () => {
      for (const line of lines) {
        line.box = line.el.getBoundingClientRect();
        for (const l of line.letters) {
          const r = l.el.getBoundingClientRect();
          l.x = r.left + r.width / 2;
        }
      }
    };

    const tick = () => {
      let moving = false;
      for (const line of lines)
        for (const l of line.letters) {
          const d = l.to - l.cur;
          if (Math.abs(d) < 0.15) l.cur = l.to;
          else {
            l.cur += d * 0.16;
            moving = true;
          }
          const v = l.cur.toFixed(2);
          if (l.el.style.getPropertyValue("--wdth") !== v) l.el.style.setProperty("--wdth", v);
        }
      raf = moving ? requestAnimationFrame(tick) : 0;
    };
    const run = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };

    /** swell by proximity g (0..1) with amplitude a, giving back c where far */
    const solve = (line: Line, g: number[]) => {
      let a = 60;
      const shape = (amp: number, c: number) => (i: number) => clamp(line.rest + amp * g[i] - c * (1 - g[i]));
      const give = line.rest - MIN;
      // too greedy for the width the others can give up? swell less
      if (total(line.letters, shape(a, give)) > line.width) {
        let lo = 0;
        let hi = a;
        for (let i = 0; i < 14; i++) {
          const mid = (lo + hi) / 2;
          if (total(line.letters, shape(mid, give)) > line.width) hi = mid;
          else lo = mid;
        }
        a = lo;
      }
      let lo = 0;
      let hi = give;
      for (let i = 0; i < 14; i++) {
        const mid = (lo + hi) / 2;
        if (total(line.letters, shape(a, mid)) > line.width) lo = mid;
        else hi = mid;
      }
      return shape(a, hi);
    };

    let stale = false;
    const move = (e: PointerEvent) => {
      // the headline leaves as soon as the page moves; nothing to do then
      if (window.scrollY > 8) return;
      if (stale) {
        stale = false;
        remeasure();
      }
      for (const line of lines) {
        const h = line.box.height;
        const dy = Math.max(0, Math.abs(e.clientY - (line.box.top + h / 2)) - h / 2);
        const v = Math.max(0, 1 - dy / (h * 0.7));
        const sigma = h * 0.5;
        const g = line.letters.map((l) => v * Math.exp(-((e.clientX - l.x) ** 2) / (2 * sigma * sigma)));
        const f = v > 0.01 ? solve(line, g) : null;
        line.letters.forEach((l, i) => (l.to = f ? f(i) : line.rest));
      }
      run();
    };
    const leave = () => {
      for (const line of lines) for (const l of line.letters) l.to = line.rest;
      run();
    };

    const fine =
      window.matchMedia("(pointer: fine) and (prefers-reduced-motion: no-preference)").matches;
    let width = 0;
    const ro = new ResizeObserver(() => {
      if (host.clientWidth !== width) {
        width = host.clientWidth;
        fit();
      }
    });
    document.fonts.ready.then(() => !dead && ro.observe(host));
    const onDown = () => (stale = true);
    // letter positions are only final once the entrance has played
    host.addEventListener("animationend", onDown);
    // once the page moves, stop re-shaping type where it stands
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      stale = true;
    };
    if (fine) {
      window.addEventListener("scroll", onScroll, { passive: true });
      window.addEventListener("pointermove", move, { passive: true });
      document.documentElement.addEventListener("pointerleave", leave);
    }
    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      host.removeEventListener("animationend", onDown);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, []);

  return (
    <div ref={root} className={className}>
      {children}
    </div>
  );
}
