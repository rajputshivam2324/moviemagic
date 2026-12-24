// The paper dust a punched perforation sheds. One canvas, idle unless a stub tears.
interface Dot { x: number; y: number; vx: number; vy: number; r: number; c: string; life: number }

export function paperDust(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  let dots: Dot[] = [];
  let frame = 0;
  let last = 0;

  const draw = (t: number) => {
    if (!ctx) return;
    const dt = Math.min(32, t - last || 16) / 16;
    last = t;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    dots = dots.filter((d) => d.life > 0);
    for (const d of dots) {
      d.vy += 0.22 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.life -= 0.022 * dt;
      ctx.globalAlpha = Math.max(0, Math.min(1, d.life * 1.6));
      ctx.fillStyle = d.c;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
    }
    frame = dots.length ? requestAnimationFrame(draw) : 0;
  };

  return {
    /** shed dots along a perforation at height y (CSS px inside the canvas) */
    burst(y: number) {
      if (!ctx) return;
      // the dust takes the colours of the surface it falls from
      const style = getComputedStyle(canvas);
      const colours = ["--ink", "--stamp", "--ink-soft"].map((v) => style.getPropertyValue(v).trim());
      const { width, height } = canvas.getBoundingClientRect();
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      for (let i = 0; i < 34; i++) {
        dots.push({
          x: 16 + Math.random() * (width - 32),
          y: y + Math.random() * 4,
          vx: (Math.random() - 0.5) * 3,
          vy: -Math.random() * 3.2,
          r: 1.5 + Math.random() * 2.5,
          c: colours[i % colours.length],
          life: 0.7 + Math.random() * 0.3,
        });
      }
      if (!frame) {
        last = 0;
        frame = requestAnimationFrame(draw);
      }
    },
    stop() {
      cancelAnimationFrame(frame);
      frame = 0;
      dots = [];
    },
  };
}
