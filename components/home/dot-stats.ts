/** Every number the dots section states, computed from the data. */
export type DotStats = {
  n: number;
  min: number;
  max: number;
  saving: number;
  maxSave: number;
  /** histogram domain; prices above `hi` share the last column */
  lo: number;
  hi: number;
  ticks: number[];
  /** axis for rupees saved */
  saveHi: number;
  saveTicks: number[];
  sumCounter: number;
  sumBest: number;
};

export function dotStats(counter: number[], best: number[]): DotStats {
  const n = counter.length;
  let min = Infinity;
  let max = 0;
  let low = Infinity;
  let saving = 0;
  let maxSave = 0;
  let sumCounter = 0;
  let sumBest = 0;
  for (let i = 0; i < n; i++) {
    min = Math.min(min, counter[i]);
    max = Math.max(max, counter[i]);
    low = Math.min(low, best[i]);
    const off = counter[i] - best[i];
    if (off >= 1) saving++;
    maxSave = Math.max(maxSave, off);
    sumCounter += counter[i];
    sumBest += best[i];
  }
  const sorted = [...counter].sort((a, b) => a - b);
  const p98 = sorted[Math.floor((n - 1) * 0.98)] ?? 0;
  const span = Math.max(100, p98 - Math.min(low, min));
  const stepSize = [25, 50, 100, 200, 250, 500, 1000].find((s) => span / s <= 6) ?? 2000;
  const lo = Math.max(0, Math.floor(Math.min(low, min) / stepSize) * stepSize);
  const hi = Math.max(lo + stepSize, Math.ceil(p98 / stepSize) * stepSize);
  const ticks: number[] = [];
  for (let t = lo; t <= hi; t += stepSize) ticks.push(t);
  const saveStep = [5, 10, 25, 50, 100, 200, 500].find((s) => maxSave / s <= 6) ?? 1000;
  const saveHi = Math.max(saveStep, Math.ceil((maxSave + 1) / saveStep) * saveStep);
  const saveTicks = Array.from({ length: saveHi / saveStep + 1 }, (_, i) => i * saveStep);
  return {
    saveHi,
    saveTicks,
    n,
    min: Math.round(min),
    max: Math.round(max),
    saving,
    maxSave: Math.round(maxSave),
    lo,
    hi,
    ticks,
    sumCounter: Math.round(sumCounter),
    sumBest: Math.round(sumBest),
  };
}

/** price → 0..1 along the axis */
export const histogramScale = (v: number, s: Pick<DotStats, "lo" | "hi">) =>
  Math.min(1, Math.max(0, (v - s.lo) / (s.hi - s.lo)));
