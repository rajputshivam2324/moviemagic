"use client";

import { Mesh, Program, RenderTarget, Renderer, Texture, Triangle } from "ogl";
import { useEffect, useRef } from "react";
import { optimised } from "./poster-url";

/* One canvas behind the whole hero. The film's poster floods the screen as a
   slow liquid field of its own colour, and the sharp poster melts out of it
   inside `frame`. A change of film melts the entire screen. Ripples follow the
   pointer. */

const RIPPLES = 12;
const MELT_MS = 1600;

const vertex = /* glsl */ `
attribute vec2 position;
attribute vec2 uv;
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position, 0.0, 1.0); }
`;

/* value noise, baked once into a tiling texture instead of computed per pixel */
const NOISE = /* glsl */ `
uniform sampler2D uNoise;
float fbm(vec2 p) { return texture2D(uNoise, p / 32.0).r; }
`;

function noiseData(size = 256, cell = 8) {
  const grid = size / cell;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const layer = (step: number) => {
    const n = size / step;
    const v = Array.from({ length: n * n }, () => Math.random());
    return (x: number, y: number) => {
      const i = Math.floor(x / step);
      const j = Math.floor(y / step);
      const fx = smooth(x / step - i);
      const fy = smooth(y / step - j);
      const at = (a: number, b: number) => v[(b % n) * n + (a % n)];
      const top = at(i, j) + (at(i + 1, j) - at(i, j)) * fx;
      const low = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fx;
      return top + (low - top) * fy;
    };
  };
  const a = layer(cell);
  const b = layer(size / (grid * 2));
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) data[(y * size + x) * 4] = (a(x, y) * 0.65 + b(x, y) * 0.35) * 255;
  return data;
}

const COMMON = /* glsl */ `
precision mediump float;
varying vec2 vUv;
uniform vec2 uRes;
uniform float uMix, uTime, uTall;
${NOISE}
`;

/* pass 1, a quarter of the size: the soft flood of the poster's colour */
const flood = /* glsl */ `
${COMMON}
uniform sampler2D uFA, uFB;
void main() {
  float aspect = uRes.x / uRes.y;
  vec2 q = vec2(vUv.x * aspect, vUv.y);
  vec2 warp = vec2(fbm(q * 1.6 + vec2(uTime * 0.09, 0.0)), fbm(q * 1.6 + vec2(4.7, -uTime * 0.07))) - 0.5;
  vec2 fold = vec2(fbm(q * 2.4 + warp * 3.0), fbm(q * 2.4 - warp * 3.0 + 7.0)) - 0.5;
  float p = uMix;
  float n = fbm(q * 2.6 + 9.0);
  float m = p <= 0.0 ? 0.0 : smoothstep(p * 1.9 - 0.33, p * 1.9 - 0.57, (1.0 - vUv.y) * 0.55 + n * 0.6);
  vec2 f = (vUv - 0.5) * 0.62 + 0.5 + warp * 0.85 + fold * 0.55;
  vec3 fa = texture2D(uFA, clamp(f + vec2(fold.x * p, p * p * 0.4), 0.0, 1.0)).rgb;
  vec3 fb = texture2D(uFB, clamp(f - vec2(fold.x * (1.0 - p), (1.0 - p) * (1.0 - p) * 0.3), 0.0, 1.0)).rgb;
  vec3 field = mix(fa, fb, m);
  float lum = dot(field, vec3(0.299, 0.587, 0.114));
  field = max(mix(vec3(lum), field, 1.5), 0.0);
  // held down where the type sits (left, or foot when tall), bright elsewhere
  float open = uTall > 0.5 ? smoothstep(0.3, 0.85, vUv.y) : smoothstep(0.3, 0.8, vUv.x);
  field *= mix(1.1, 1.75, open) / (1.0 + lum * mix(3.8, 0.7, open));
  field += field * smoothstep(0.0, 0.35, fold.x) * mix(0.2, 1.1, open);
  gl_FragColor = vec4(field, 1.0);
}
`;

/* pass 2, full size: the sharp poster, the melt and the ripples */
const fragment = /* glsl */ `
${COMMON}
uniform sampler2D uA, uB, uFlood;
uniform vec2 uSizeA, uSizeB;
uniform vec4 uRect;           // the sharp poster: x0, y0, x1, y1 (y up)
uniform float uCss, uRipples;
uniform vec4 uRip[${RIPPLES}];

// cover-fit, keeping more of the top of the poster where the faces are
vec2 cover(vec2 uv, vec2 img, float box) {
  float pic = img.x / img.y;
  vec2 s = box > pic ? vec2(1.0, pic / box) : vec2(box / pic, 1.0);
  float x = (uv.x - 0.5) * s.x + 0.5;
  float fromTop = (1.0 - uv.y) * s.y + (1.0 - s.y) * 0.25;
  return clamp(vec2(x, 1.0 - fromTop), 0.001, 0.999);
}

void main() {
  float aspect = uRes.x / uRes.y;
  vec2 push = vec2(0.0);
  float lift = 0.0;
  if (uRipples > 0.0) {
    for (int i = 0; i < ${RIPPLES}; i++) {
      vec4 r = uRip[i];
      if (r.w <= 0.0) continue;
      vec2 d = (vUv - r.xy) * vec2(aspect, 1.0);
      float len = length(d) + 0.0001;
      float front = r.z * 0.55;
      float ring = exp(-pow((len - front) * 10.0, 2.0)) * exp(-r.z * 2.2) * r.w;
      float wave = sin((len - front) * 42.0) * ring;
      push += d / len * wave;
      lift += wave;
    }
  }
  vec2 uv = vUv + push * 0.045;
  vec2 q = vec2(uv.x * aspect, uv.y);
  vec3 col = texture2D(uFlood, uv).rgb;

  // the sharp poster, its edges running into the flood
  vec2 size = max(uRect.zw - uRect.xy, vec2(0.001));
  float dl = uRect.x > 0.004 ? (uv.x - uRect.x) * aspect : 1.0;
  float dr = uRect.z < 0.996 ? (uRect.z - uv.x) * aspect : 1.0;
  float db = uRect.y > 0.004 ? uv.y - uRect.y : 1.0;
  float dt = uRect.w < 0.996 ? uRect.w - uv.y : 1.0;
  float near = min(min(dl / 0.2, dr / 0.07), min(dt / 0.09, db / 0.09));
  if (near > -0.7) {
    float edge = near + fbm(q * 4.5 + vec2(0.0, uTime * 0.16)) - 0.5 + (fbm(q * 9.0) - 0.5) * 0.3;
    float alpha = smoothstep(0.0, 0.9, edge);
    float p = uMix;
    float n = fbm(q * 2.6 + 9.0);
    vec2 warp = vec2(fbm(q * 1.6 + vec2(uTime * 0.09, 0.0)), fbm(q * 1.6 + vec2(4.7, -uTime * 0.07))) - 0.5;
    vec2 local = (uv - uRect.xy) / size + warp * (1.0 - smoothstep(0.1, 1.6, edge)) * 0.35;
    float box = size.x * aspect / size.y;
    vec3 sharp;
    if (p > 0.0) {
      float drip = fbm(vec2(local.x * 7.0, 3.0));
      float m = smoothstep(p * 1.9 - 0.33, p * 1.9 - 0.57, (1.0 - vUv.y) * 0.55 + n * 0.6);
      vec2 a = local + vec2((n - 0.5) * 0.25 * p, p * p * (0.12 + drip * 0.6));
      vec2 b = local + vec2((0.5 - n) * 0.25 * (1.0 - p), -(1.0 - p) * (1.0 - p) * (0.08 + drip * 0.3));
      sharp = mix(texture2D(uA, cover(a, uSizeA, box)).rgb, texture2D(uB, cover(b, uSizeB, box)).rgb, m);
    } else {
      sharp = texture2D(uA, cover(local, uSizeA, box)).rgb;
    }
    col = mix(col, sharp, alpha);
  }
  col += lift * 0.3;
  // the header sits on the picture: hold the top edge down far enough to read it
  float top = smoothstep(1.0 - 150.0 / uCss, 1.0, vUv.y);
  col *= mix(1.0, 0.3 / (0.3 + dot(col, vec3(0.299, 0.587, 0.114))), top);
  gl_FragColor = vec4(col, 1.0);
}
`;

type Api = { show: (i: number) => void };
type Loaded = { sharp: HTMLImageElement; field: HTMLCanvasElement };

export function LiquidBackdrop({
  posters,
  index,
  paused,
  frame,
  onLive,
  still,
}: {
  posters: string[];
  index: number;
  paused: boolean;
  frame: React.RefObject<HTMLElement | null>;
  onLive: (live: boolean) => void;
  still: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const indexRef = useRef(index);
  const pausedRef = useRef(paused);
  const key = posters.join("|");

  useEffect(() => {
    const host = box.current!;
    const section = host.closest("section")!;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !posters.length) return;
    let renderer: Renderer;
    try {
      renderer = new Renderer({ dpr: Math.min(devicePixelRatio, 1.5), depth: false, antialias: false });
      if (!renderer.gl) return;
    } catch {
      return;
    }
    const gl = renderer.gl;
    const canvas = gl.canvas as HTMLCanvasElement;
    canvas.className = "absolute inset-0 size-full";
    canvas.setAttribute("aria-hidden", "true");

    const tex = () => new Texture(gl, { generateMipmaps: false, minFilter: gl.LINEAR, magFilter: gl.LINEAR });
    const ripples = Array.from({ length: RIPPLES }, () => [0, 0, 0, 0]);
    const noise = new Texture(gl, {
      image: noiseData(),
      width: 256,
      height: 256,
      wrapS: gl.REPEAT,
      wrapT: gl.REPEAT,
      generateMipmaps: false,
      minFilter: gl.LINEAR,
      magFilter: gl.LINEAR,
      flipY: false,
    });
    const target = new RenderTarget(gl, { width: 4, height: 4, depth: false });
    const shared = {
      uNoise: { value: noise },
      uRes: { value: [1, 1] },
      uMix: { value: 0 },
      uTime: { value: 0 },
      uTall: { value: 0 },
    };
    const under = new Program(gl, {
      vertex,
      fragment: flood,
      uniforms: { ...shared, uFA: { value: tex() }, uFB: { value: tex() } },
    });
    const over = new Program(gl, {
      vertex,
      fragment,
      uniforms: {
        ...shared,
        uFlood: { value: target.texture },
        uA: { value: tex() },
        uB: { value: tex() },
        uSizeA: { value: [2, 3] },
        uSizeB: { value: [2, 3] },
        uRect: { value: [0, 0, 1, 1] },
        uCss: { value: 900 },
        uRipples: { value: 0 },
        uRip: { value: ripples },
      },
    });
    const geometry = new Triangle(gl);
    const low = new Mesh(gl, { geometry, program: under });
    const full = new Mesh(gl, { geometry, program: over });
    const u = { ...over.uniforms, ...under.uniforms };
    const paint = () => {
      renderer.render({ scene: low, target });
      renderer.render({ scene: full });
    };

    const cache = new Map<number, Promise<Loaded>>();
    const load = (i: number) => {
      let p = cache.get(i);
      if (!p) {
        p = new Promise<Loaded>((resolve, reject) => {
          const img = new Image();
          img.decoding = "async";
          img.onload = () => {
            // a few dozen soft pixels are all the flood needs
            const field = document.createElement("canvas");
            field.width = 24;
            field.height = 36;
            const ctx = field.getContext("2d")!;
            ctx.filter = "blur(1px)";
            ctx.drawImage(img, -2, -2, 28, 40);
            resolve({ sharp: img, field });
          };
          img.onerror = () => {
            cache.delete(i);
            reject(new Error("poster failed"));
          };
          img.src = optimised(posters[i]);
        });
        cache.set(i, p);
      }
      return p;
    };

    let raf = 0;
    let dead = false;
    let visible = true;
    let meltFrom = 0;
    let shown = -1;
    let wanted = -1;
    let next: Loaded | null = null;
    let last = 0;
    let drawn = 0;
    let slot = 0;
    let time = 4;

    const put = (slotName: "A" | "B", l: Loaded) => {
      const sharp = u[`u${slotName}`].value as Texture;
      sharp.image = l.sharp;
      sharp.needsUpdate = true;
      const field = u[`uF${slotName}`].value as Texture;
      field.image = l.field;
      field.needsUpdate = true;
      u[`uSize${slotName}`].value = [l.sharp.naturalWidth, l.sharp.naturalHeight];
    };
    const settle = () => {
      if (!next) return;
      put("A", next);
      next = null;
      meltFrom = 0;
      u.uMix.value = 0;
    };

    // Still while the page is moving, and once a third of the hero is covered.
    let height = 1;
    let moving = 0;
    let slow = 0;
    let frames = 0;
    const seen = () => visible && !document.hidden && window.scrollY < height / 3;

    const tick = (now: number) => {
      raf = 0;
      if (dead) return;
      const gap = now - (last || now);
      const dt = Math.min(gap / 1000, 0.05);
      last = now;
      if (now < moving) {
        if (seen()) raf = requestAnimationFrame(tick);
        else last = 0;
        return;
      }
      // step the resolution down if frames are not keeping up
      if (gap > 0) {
        slow += gap > 21 ? 1 : 0;
        if (++frames === 45) {
          if (slow > 20 && renderer.dpr > 0.75) {
            renderer.dpr = Math.max(0.75, renderer.dpr - 0.25);
            resize();
          }
          frames = slow = 0;
        }
      }
      let busy = false;
      for (const r of ripples) {
        if (r[3] <= 0) continue;
        r[2] += dt;
        if (r[2] > 1.8) r[3] = 0;
        else busy = true;
      }
      if (meltFrom) {
        const t = Math.min((now - meltFrom) / MELT_MS, 1);
        u.uMix.value = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
        if (t >= 1) settle();
        else busy = true;
      }
      if (!pausedRef.current) time += dt;
      u.uTime.value = time;
      u.uRipples.value = ripples.some((r) => r[3] > 0) ? 1 : 0;
      // the drifting flood is slow enough for 30 frames a second
      if (busy || now - drawn > 30) {
        paint();
        drawn = now;
      }
      if (seen() && (busy || !pausedRef.current)) raf = requestAnimationFrame(tick);
      else last = 0;
    };
    const run = () => {
      if (!raf && !dead && seen()) raf = requestAnimationFrame(tick);
    };

    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      renderer.setSize(w, h);
      canvas.style.width = canvas.style.height = "100%";
      target.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    };

    const measure = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      height = h;
      resize();
      u.uRes.value = [w, h];
      u.uTall.value = h > w ? 1 : 0;
      u.uCss.value = h;
      // layout offsets, so the scroll-driven transforms do not distort them
      const el = frame.current!;
      let x = 0;
      let y = 0;
      for (let n: HTMLElement | null = el; n && n !== section; n = n.offsetParent as HTMLElement | null) {
        x += n.offsetLeft;
        y += n.offsetTop;
      }
      x -= host.offsetLeft + ((host.offsetParent as HTMLElement | null)?.offsetLeft ?? 0);
      y -= host.offsetTop + ((host.offsetParent as HTMLElement | null)?.offsetTop ?? 0);
      u.uRect.value = [x / w, 1 - (y + el.offsetHeight) / h, (x + el.offsetWidth) / w, 1 - y / h];
      drawn = 0;
      if (shown >= 0) paint();
      run();
    };

    const show = async (i: number) => {
      if (i === wanted || !posters[i]) return;
      wanted = i;
      try {
        const l = await load(i);
        if (dead || wanted !== i) return;
        if (shown < 0) {
          put("A", l);
          put("B", l);
          shown = i;
          host.appendChild(canvas);
          measure();
          onLive(true);
        } else {
          settle();
          put("B", l);
          next = l;
          meltFrom = performance.now();
          shown = i;
        }
        run();
        load((i + 1) % posters.length).catch(() => {});
      } catch {
        wanted = shown; // keep what is on screen
      }
    };

    let px = -1;
    let py = -1;
    const ripple = (e: PointerEvent, strength?: number) => {
      const r = host.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = 1 - (e.clientY - r.top) / r.height;
      const moved = Math.hypot((x - px) * r.width, (y - py) * r.height);
      if (strength === undefined && moved < 26) return;
      px = x;
      py = y;
      const s = ripples[slot++ % RIPPLES];
      s[0] = x;
      s[1] = y;
      s[2] = 0;
      s[3] = strength ?? Math.min(0.3 + moved / 110, 0.9);
      run();
    };
    const onMove = (e: PointerEvent) => ripple(e);
    const onDown = (e: PointerEvent) => ripple(e, 1);
    const onLost = (e: Event) => {
      e.preventDefault();
      dead = true;
      canvas.remove();
      onLive(false);
    };

    const ro = new ResizeObserver(measure);
    ro.observe(host);
    ro.observe(frame.current!);
    const io = new IntersectionObserver(([en]) => {
      visible = en.isIntersecting;
      run();
    });
    io.observe(host);
    section.addEventListener("pointermove", onMove);
    section.addEventListener("pointerdown", onDown);
    canvas.addEventListener("webglcontextlost", onLost);
    document.addEventListener("visibilitychange", run);
    const onScroll = () => {
      moving = performance.now() + 160;
      run();
    };
    window.addEventListener("scroll", onScroll, { passive: true });

    api.current = { show: (i) => (show(i), run()) };
    show(Math.min(indexRef.current, posters.length - 1));

    return () => {
      dead = true;
      api.current = null;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      section.removeEventListener("pointermove", onMove);
      section.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("webglcontextlost", onLost);
      document.removeEventListener("visibilitychange", run);
      window.removeEventListener("scroll", onScroll);
      canvas.remove();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      onLive(false);
    };
    // posters are compared by value through `key`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    indexRef.current = index;
    pausedRef.current = paused;
    api.current?.show(index);
  }, [index, paused]);

  return (
    <div ref={box} className="hero-canvas">
      {still}
    </div>
  );
}
