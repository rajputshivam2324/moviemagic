"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

/** A ticket whose stub tears away on hover or focus, shedding paper dots from
 *  the perforation. */
export function TearTicket({ href, main, stub }: { href: string; main: React.ReactNode; stub: React.ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const raf = useRef(0);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const burst = () => {
    const c = canvas.current;
    if (!c || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    cancelAnimationFrame(raf.current);
    const { width: w, height: h } = c.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio, 1.75);
    c.width = w * dpr;
    c.height = h * dpr;
    const ctx = c.getContext("2d")!;
    ctx.scale(dpr, dpr);
    const bone = getComputedStyle(c).getPropertyValue("--bone");
    const bits = Array.from({ length: 34 }, () => ({
      x: w / 2 + (Math.random() - 0.5) * 8,
      y: Math.random() * (h - 70),
      vx: (Math.random() - 0.5) * 130,
      vy: -40 - Math.random() * 90,
      r: 1.5 + Math.random() * 2.5,
    }));
    let last = performance.now();
    const start = last;
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      ctx.clearRect(0, 0, w, h);
      const fade = 1 - (now - start) / 900;
      if (fade <= 0) return;
      ctx.globalAlpha = Math.min(1, fade * 1.6);
      for (const b of bits) {
        b.vy += 520 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, 6.283);
        ctx.fillStyle = bone;
        ctx.fill();
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };

  return (
    <Link href={href} className="tear" onPointerEnter={(e) => e.pointerType === "mouse" && burst()} onFocus={burst}>
      <span className="tear-main ticket">{main}</span>
      <span className="tear-stub">
        <canvas ref={canvas} aria-hidden className="tear-dust" />
        <span className="tear-paper ticket">{stub}</span>
      </span>
    </Link>
  );
}
