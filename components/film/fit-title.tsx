"use client";

// A title set like a single-screen cinema's painted hoarding: every line is
// sized to fill the column, then squeezes in along the font's width axis.
// The server sends an estimate so it reads correctly before (or without) JS.
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { splitLines } from "./split-lines";
import s from "./fit-title.module.css";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function FitTitle({
  text,
  as: Tag = "h1",
  max = 320,
  tall = 0.22,
  className,
}: {
  text: string;
  as?: "h1" | "h2" | "p";
  /** largest line size in px */
  max?: number;
  /** largest line size as a share of the screen height */
  tall?: number;
  className?: string;
}) {
  const box = useRef<HTMLHeadingElement>(null);
  const lines = splitLines(text);

  useIsoLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    let width = 0;
    const fit = () => {
      width = el.clientWidth;
      // keep the title from pushing the prices off the first screen
      const cap = Math.min(max, Math.max(96, window.innerHeight * tall));
      for (const line of el.querySelectorAll<HTMLElement>("[data-line]")) {
        const probe = line.querySelector<HTMLElement>("[data-probe]")!;
        const per = probe.getBoundingClientRect().width / parseFloat(getComputedStyle(probe).fontSize);
        if (per > 0) line.style.fontSize = `${Math.floor(Math.min(cap, (width - 8) / per))}px`;
      }
    };
    fit();
    document.fonts?.ready.then(fit);
    const ro = new ResizeObserver(() => el.clientWidth !== width && fit());
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, max, tall]);

  return (
    <Tag ref={box} className={cn(s.title, "type-poster", className)}>
      <span className="sr-only">{text}</span>
      {lines.map((line, i) => (
        <span
          key={i}
          aria-hidden
          data-line
          className={s.line}
          style={{ fontSize: `min(${Math.round(max * 0.75)}px, max(96px, ${Math.round(tall * 100)}vh), ${(100 / (line.length * 0.5 + 0.2)).toFixed(2)}cqi)`, "--i": i } as CSSProperties}
        >
          <span className={s.text}>{line}</span>
          <span data-probe className={s.probe}>
            {line}
          </span>
        </span>
      ))}
    </Tag>
  );
}
