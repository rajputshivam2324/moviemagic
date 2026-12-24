"use client";

import { Geometry, Mesh, Program, Renderer } from "ogl";
import { useEffect, useRef, useState } from "react";
import { Roll } from "@/components/motion/roll";
import { histogramScale, type DotStats } from "./dot-stats";

/* One GL point per show. Scroll moves every dot through three arrangements:
   the rupee sign, the full prices, then the prices you can actually get. */

const vertex = /* glsl */ `
attribute vec2 aFrom, aSign, aHist, aBest, aData;
uniform vec2 uRes, uPointer;
uniform float uDpr, uTime, uA, uB, uC, uSign, uSize, uBig, uTop;
varying float vRed;
float ease(float t) { return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) / 2.0; }
float stagger(float p, float r) { return ease(clamp(p * 1.45 - r * 0.45, 0.0, 1.0)); }
void main() {
  float r = aData.y;
  float b = stagger(uB, r);
  float c = stagger(uC, fract(r * 7.13));
  vec2 p = mix(aFrom, aSign, stagger(uA, r));
  p += vec2(sin(uTime * (0.6 + r) + r * 40.0), cos(uTime * (0.5 + r * 0.8) + r * 71.0)) * (1.0 + r * 2.5) * (1.0 - b);
  // the glyph sinks under the caption line before the wide captions take over
  p.y = mix(p.y, uTop + p.y * (1.0 - uTop / uRes.y), smoothstep(0.0, 0.4, uB));
  p = mix(p, aHist, b);
  p.x += sin(b * 3.14159) * 90.0 * (r - 0.5);
  // shows with a saving move up into their new places; the rest drop away
  p.x = mix(p.x, aBest.x, c);
  p.y = mix(p.y, aBest.y, aData.x > 0.5 ? c : c * c * c);
  p.y -= sin(c * 3.14159) * min(60.0 + 120.0 * r, max(p.y - uTop, 0.0)) * aData.x;
  vec2 d = p - uPointer;
  float len = length(d);
  float f = 1.0 - smoothstep(0.0, 90.0, len);
  p += d / max(len, 1.0) * f * f * 44.0;
  gl_Position = vec4(p.x / uRes.x * 2.0 - 1.0, 1.0 - p.y / uRes.y * 2.0, 0.0, 1.0);
  gl_PointSize = mix(mix(uSign, uSize, b), uBig, c * aData.x) * uDpr;
  vRed = aData.x * smoothstep(0.05, 0.4, uC);
}
`;

const fragment = /* glsl */ `
precision mediump float;
uniform vec3 uInk, uStamp;
varying float vRed;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float alpha = 1.0 - smoothstep(0.38, 0.5, d);
  if (alpha <= 0.0) discard;
  gl_FragColor = vec4(mix(uInk, uStamp, vRed) * alpha, alpha);
}
`;

const rgb = (hex: string) => {
  const n = parseInt(hex.trim().slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

/** random points inside the rupee glyph, drawn with the page's own typeface */
function signPoints(n: number, w: number, h: number): { pts: Float32Array; area: number } {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const family = getComputedStyle(document.body).fontFamily;
  let size = h;
  ctx.font = `800 ${size}px ${family}`;
  let m = ctx.measureText("₹");
  size *= Math.min(
    (h * 0.94) / (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent),
    (w * 0.94) / (m.actualBoundingBoxLeft + m.actualBoundingBoxRight),
  );
  ctx.font = `800 ${size}px ${family}`;
  m = ctx.measureText("₹");
  const x = (w - (m.actualBoundingBoxRight + m.actualBoundingBoxLeft)) / 2 + m.actualBoundingBoxLeft;
  const y = (h - (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent)) / 2 + m.actualBoundingBoxAscent;
  ctx.fillText("₹", x, y);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const inside: number[] = [];
  for (let i = 0; i < canvas.width * canvas.height; i++) if (data[i * 4 + 3] > 128) inside.push(i);
  const pts = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const p = inside.length ? inside[Math.floor(((i + Math.random()) / n) * inside.length)] : 0;
    pts[i * 2] = (p % canvas.width) + Math.random();
    pts[i * 2 + 1] = Math.floor(p / canvas.width) + Math.random();
  }
  return { pts, area: inside.length };
}

export function PriceDots({
  counter,
  best,
  stats,
  cityName,
  fallback,
}: {
  counter: number[];
  best: number[];
  stats: DotStats;
  cityName: string;
  fallback: React.ReactNode;
}) {
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const sign = useRef<HTMLDivElement>(null);
  const plot = useRef<HTMLDivElement>(null);
  // null until mounted: the server text carries the real numbers
  const [step, setStep] = useState<number | null>(null);
  const [nogl, setNogl] = useState(false);
  const dataKey = `${counter.length}:${stats.sumCounter}:${stats.sumBest}`;

  useEffect(() => {
    const host = stage.current!;
    const flat = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let renderer: Renderer;
    try {
      renderer = new Renderer({ alpha: true, premultipliedAlpha: true, dpr: Math.min(devicePixelRatio, 1.5) });
      if (!renderer.gl) throw new Error("no webgl");
    } catch {
      setNogl(true);
      return;
    }
    setNogl(false);
    // the still picture is the last state, so the labels must be too
    if (flat) setStep(2);
    const gl = renderer.gl;
    const canvas = gl.canvas as HTMLCanvasElement;
    canvas.className = "dots-canvas";
    canvas.setAttribute("aria-hidden", "true");
    host.prepend(canvas);

    const n = counter.length;
    const seeds = Float32Array.from({ length: n * 3 }, () => Math.random());
    const data = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      data[i * 2] = counter[i] - best[i] >= 1 ? 1 : 0;
      data[i * 2 + 1] = seeds[i * 3 + 2];
    }
    const buf = () => ({ size: 2, data: new Float32Array(n * 2), usage: gl.DYNAMIC_DRAW });
    const geometry = new Geometry(gl, {
      aFrom: buf(),
      aSign: buf(),
      aHist: buf(),
      aBest: buf(),
      aData: { size: 2, data },
    });
    const css = getComputedStyle(section.current!);
    const program = new Program(gl, {
      vertex,
      fragment,
      transparent: true,
      depthTest: false,
      uniforms: {
        uRes: { value: [1, 1] },
        uPointer: { value: [-999, -999] },
        uDpr: { value: renderer.dpr },
        uTime: { value: 0 },
        uA: { value: flat ? 1 : 0 },
        uB: { value: flat ? 1 : 0 },
        uC: { value: flat ? 1 : 0 },
        uSign: { value: 4 },
        uSize: { value: 4 },
        uBig: { value: 4 },
        uTop: { value: 0 },
        uInk: { value: rgb(css.getPropertyValue("--ink")) },
        uStamp: { value: rgb(css.getPropertyValue("--stamp")) },
      },
    });
    const points = new Mesh(gl, { mode: gl.POINTS, geometry, program });
    const u = program.uniforms;

    const layout = () => {
      const s = host.getBoundingClientRect();
      const gr = sign.current!.getBoundingClientRect();
      const pr = plot.current!.getBoundingClientRect();
      renderer.setSize(s.width, s.height);
      u.uRes.value = [s.width, s.height];

      const a = geometry.attributes;
      const from = a.aFrom.data as Float32Array;
      const to = a.aSign.data as Float32Array;
      const hist = a.aHist.data as Float32Array;
      const low = a.aBest.data as Float32Array;

      const { pts, area } = signPoints(n, gr.width, gr.height);
      // the swarm starts around its own glyph, never over the words
      const x0 = gr.left - s.left;
      const y0 = gr.top - s.top;
      for (let i = 0; i < n; i++) {
        to[i * 2] = x0 + pts[i * 2];
        to[i * 2 + 1] = y0 + pts[i * 2 + 1];
        const turn = seeds[i * 3] * Math.PI * 2;
        const far = Math.sqrt(seeds[i * 3 + 1]) * (0.75 + 0.35 * seeds[i * 3 + 2]);
        from[i * 2] = x0 + (gr.width / 2) * (1 + Math.cos(turn) * far);
        from[i * 2 + 1] = y0 + (gr.height / 2) * (1 + Math.sin(turn) * far);
      }
      // the tallest caption, measured from the stage: the plot starts below it
      u.uTop.value = pr.top - s.top + 2;
      u.uSign.value = Math.min(16, Math.max(2.5, Math.sqrt(area / n) * 0.9));

      const left = pr.left - s.left;
      const floor = pr.bottom - s.top;
      // stacked columns on an axis; returns the dot size that fills the plot best
      const stack = (out: Float32Array, ids: number[], value: (i: number) => number, lo: number, hi: number, bins: number, max: number) => {
        const band = pr.width / bins;
        const binOf = (i: number) => Math.min(bins - 1, Math.max(0, Math.floor(histogramScale(value(i), { lo, hi }) * bins)));
        const count = new Array<number>(bins).fill(0);
        for (const i of ids) count[binOf(i)]++;
        const tallest = Math.max(1, ...count);
        let d = 0;
        let cols = 1;
        for (let c = 1; c <= 24; c++) {
          const size = Math.min(max, (band * 0.86) / c, pr.height / Math.ceil(tallest / c));
          if (size > d) [d, cols] = [size, c];
        }
        // a little air between rows, so a few dots still climb the plot
        const rowH = Math.min(d * 1.9, pr.height / Math.ceil(tallest / cols));
        const used = new Array<number>(bins).fill(0);
        for (const i of ids) {
          const bin = binOf(i);
          const k = used[bin]++;
          out[i * 2] = left + bin * band + (band - cols * d) / 2 + ((k % cols) + 0.5) * d;
          out[i * 2 + 1] = floor - (Math.floor(k / cols) + 0.5) * rowH - 2;
        }
        return d * 0.92;
      };
      const all = Array.from({ length: n }, (_, i) => i);
      const priceBins = Math.round(Math.min(44, Math.max(14, pr.width / 30)));
      u.uSize.value = stack(hist, all, (i) => counter[i], stats.lo, stats.hi, priceBins, n < 600 ? 22 : 14);

      const savers = all.filter((i) => data[i * 2]).sort((a, b) => counter[a] - best[a] - (counter[b] - best[b]));
      u.uBig.value = u.uSize.value;
      if (savers.length) {
        const bins = Math.round(Math.min(14, Math.max(7, pr.width / 100)));
        u.uBig.value = stack(low, savers, (i) => counter[i] - best[i], 0, stats.saveHi, bins, 46);
      }
      for (let i = 0; i < n; i++) {
        if (data[i * 2]) continue;
        low[i * 2] = hist[i * 2];
        // with nothing to save anywhere, the price picture stays
        low[i * 2 + 1] = savers.length ? s.height + 40 + seeds[i * 3] * s.height * 0.5 : hist[i * 2 + 1];
      }
      for (const key of ["aFrom", "aSign", "aHist", "aBest"] as const) a[key].needsUpdate = true;

      // the flat picture; otherwise it uploads the buffers before anyone scrolls
      draw();
      dirty = true;
    };

    let raf = 0;
    let dead = false;
    let visible = false;
    // page coordinates, read on resize only: nothing is measured while scrolling
    let top = 0;
    let range = 1;
    let vh = 1;
    let drawnAt = 0;
    let dirty = true;
    let lastKey = "";
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    const draw = () => renderer.render({ scene: points });
    const place = () => {
      vh = host.clientHeight;
      top = section.current!.getBoundingClientRect().top + window.scrollY;
      range = Math.max(1, section.current!.offsetHeight - vh);
      dirty = true;
    };

    const frame = (now: number) => {
      raf = 0;
      if (dead) return;
      const y = top - window.scrollY; // section top, in the viewport
      // nothing is drawn while the hero still covers most of the screen
      if (y < vh * 0.6) {
        const p = clamp(-y / range);
        const a = clamp(1 - y / (vh * 0.6));
        const b = clamp((p - 0.16) / 0.26);
        const c = clamp((p - 0.56) / 0.26);
        const key = `${a.toFixed(3)}:${b.toFixed(3)}:${c.toFixed(3)}`;
        // the drift only shows before the columns form; 30 frames a second is plenty
        const drifting = b < 1 && now - drawnAt > 32;
        if (dirty || drifting || key !== lastKey) {
          u.uA.value = a;
          u.uB.value = b;
          u.uC.value = c;
          u.uTime.value = now / 1000;
          draw();
          drawnAt = now;
          lastKey = key;
          dirty = false;
          setStep(p < 0.28 ? 0 : p < 0.66 ? 1 : 2);
        }
        if (visible && !document.hidden && b < 1) raf = requestAnimationFrame(frame);
      }
    };
    const run = () => {
      if (!raf && !dead && visible && !flat) raf = requestAnimationFrame(frame);
    };

    let width = 0;
    let height = 0;
    const ro = new ResizeObserver(() => {
      // leaving the page fires this once more, after React has let go of the nodes
      if (!sign.current || !plot.current || !section.current) return;
      // a phone's address bar changes the height by a few pixels; ignore that
      if (host.clientWidth !== width || Math.abs(host.clientHeight - height) >= 90) {
        width = host.clientWidth;
        height = host.clientHeight;
        layout();
      }
      place();
      run();
    });
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) place();
      run();
    });
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      u.uPointer.value = [e.offsetX, e.offsetY];
      dirty = true;
      run();
    };
    const onLeave = () => {
      u.uPointer.value = [-999, -999];
      dirty = true;
      run();
    };
    const onLost = (e: Event) => {
      e.preventDefault();
      dead = true;
      canvas.remove();
      setStep(null);
      setNogl(true);
    };
    document.fonts.ready.then(() => {
      if (dead) return;
      ro.observe(host);
      ro.observe(document.body);
      io.observe(host);
    });
    if (!flat) {
      host.addEventListener("pointermove", onMove);
      host.addEventListener("pointerleave", onLeave);
    }
    canvas.addEventListener("webglcontextlost", onLost);
    document.addEventListener("visibilitychange", run);
    window.addEventListener("scroll", run, { passive: true });

    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("webglcontextlost", onLost);
      document.removeEventListener("visibilitychange", run);
      window.removeEventListener("scroll", run);
      canvas.remove();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
    // the arrays are compared through `dataKey`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataKey]);

  const active = step ?? 0;

  return (
    <section ref={section} data-paper="red" className="dots" data-nogl={nogl || undefined} aria-label={`Ticket prices in ${cityName}`}>
      <div ref={stage} className="dots-stage">
        <div ref={sign} aria-hidden className="dots-sign" />
        <div className="dots-captions">
          <p className="dots-caption" data-on={active === 0 || undefined}>
            <span className="dots-huge">
              <Roll value={stats.n} />
            </span>{" "}
            <span className="dots-words">shows in {cityName}, one dot each.</span>
          </p>
          <p className="dots-caption" data-on={active === 1 || undefined}>
            <span className="dots-huge">
              <Roll value={stats.min} rupees />
              <span className="dots-to"> to </span>
              <Roll value={stats.max} rupees />
            </span>{" "}
            <span className="dots-words">is what one seat costs at the counter.</span>
          </p>
          <p className="dots-caption" data-on={active === 2 || undefined}>
            {stats.saving > 0 ? (
              <>
                <span className="dots-huge">
                  <Roll value={stats.saving} />
                </span>{" "}
                <span className="dots-words">
                  of them get cheaper, by up to{" "}
                  <span className="dots-red">
                    <Roll value={stats.maxSave} rupees />
                  </span>{" "}
                  a seat.
                </span>
              </>
            ) : (
              <span className="dots-words">No offer beats the full price today.</span>
            )}
          </p>
        </div>

        <div ref={plot} className="dots-plot" data-on={active > 0 || undefined}>
          {fallback}
          {(() => {
            const saved = stats.saving > 0 && step !== null && active === 2;
            const lo = saved ? 0 : stats.lo;
            const hi = saved ? stats.saveHi : stats.hi;
            const ticks = saved ? stats.saveTicks : stats.ticks;
            return (
              <>
                <div aria-hidden className="dots-axis">
                  {ticks.map((t, i) => (
                    <span
                      key={t}
                      // thinned on phones, always keeping both ends
                      data-minor={(ticks.length - 1 - i) % 2 === 1 || undefined}
                      style={{ left: `${histogramScale(t, { lo, hi }) * 100}%` }}
                    >
                      ₹{t.toLocaleString("en-IN")}
                      {!saved && t === hi && stats.max > hi ? "+" : ""}
                    </span>
                  ))}
                </div>
                <p aria-hidden className="dots-axis-title">
                  {saved ? "Rupees saved on one seat" : "Price of one seat, fees included"}
                </p>
              </>
            );
          })()}
        </div>

        <a href="#films" className="dots-skip">
          Skip to the films
        </a>
      </div>
    </section>
  );
}
