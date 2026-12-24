"use client";

import { useEffect, useRef } from "react";

export type Reel = { film: string; price: string; how: string | null };

/** One line of real deals. The movement is a single compositor animation of
 *  `transform`; scrolling only changes how fast it plays. */
export function OfferMarquee({ items }: { items: Reel[] }) {
  const host = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const empty = !items.length;

  useEffect(() => {
    const el = host.current;
    const line = track.current;
    if (!el || !line || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // the track holds two identical halves; about 90px a second
    const anim = line.animate([{ transform: "translate3d(0,0,0)" }, { transform: "translate3d(-50%,0,0)" }], {
      duration: (line.scrollWidth / 2 / 90) * 1000,
      iterations: Infinity,
    });
    anim.pause();
    let inView = false;
    let held = false;
    let last = window.scrollY;
    let calm: ReturnType<typeof setTimeout>;
    const sync = () => (inView && !held ? anim.play() : anim.pause());
    const onScroll = () => {
      const y = window.scrollY;
      const v = y - last;
      last = y;
      if (!inView) return;
      anim.updatePlaybackRate(Math.min(1 + Math.abs(v) / 12, 7));
      clearTimeout(calm);
      calm = setTimeout(() => anim.updatePlaybackRate(1), 140);
    };
    const io = new IntersectionObserver(([e]) => {
      inView = e.isIntersecting;
      sync();
    });
    io.observe(el);
    const enter = () => ((held = true), sync());
    const leave = () => ((held = false), sync());
    el.addEventListener("pointerenter", enter);
    el.addEventListener("pointerleave", leave);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearTimeout(calm);
      io.disconnect();
      anim.cancel();
      el.removeEventListener("pointerenter", enter);
      el.removeEventListener("pointerleave", leave);
      window.removeEventListener("scroll", onScroll);
    };
  }, [empty, items.length]);

  if (empty) return null;
  // enough copies in each half to cover a wide screen even with one deal
  const half = Array.from({ length: Math.max(1, Math.ceil(6 / items.length)) }, () => items).flat();

  return (
    <div ref={host} data-paper="red" className="reel">
      <ul className="sr-only">
        {items.map((it, i) => (
          <li key={i}>
            {it.film}, {it.price}
            {it.how ? `, ${it.how}` : ""}
          </li>
        ))}
      </ul>
      <div ref={track} aria-hidden className="reel-track type-poster">
        {[0, 1].map((copy) => (
          <div key={copy} className="flex shrink-0 items-baseline">
            {half.map((it, i) => (
              <p key={i} className="flex shrink-0 items-baseline gap-[0.28em] pr-[0.55em]">
                <span>{it.film}</span>
                <span className="reel-price">{it.price}</span>
                {it.how && <span>{it.how}</span>}
                <span className="reel-punch" />
              </p>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
