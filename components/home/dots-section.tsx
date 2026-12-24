import { inr } from "@/lib/format";
import type { PriceDots as Dots } from "@/lib/data/view-types";
import { dotStats, histogramScale, type DotStats } from "./dot-stats";
import { PriceDots } from "./price-dots";
import "./dots.css";

/** Below this many shows a particle field reads as noise, so it is left out. */
export const MIN_DOTS = 150;

export function DotsSection({ dots, cityName }: { dots: Dots; cityName: string }) {
  if (dots.counter.length < MIN_DOTS) return null;
  const stats = dotStats(dots.counter, dots.best);
  return (
    <>
      <p className="sr-only">
        {stats.n.toLocaleString("en-IN")} shows in {cityName}. At the counter one seat costs {inr(stats.min)} to{" "}
        {inr(stats.max)}, fees included. {stats.saving.toLocaleString("en-IN")} of them get cheaper with an offer, by up
        to {inr(stats.maxSave)} a seat.
      </p>
      <PriceDots
        counter={dots.counter}
        best={dots.best}
        stats={stats}
        cityName={cityName}
        fallback={<Bars dots={dots} stats={stats} />}
      />
    </>
  );
}

/** Still histogram for visitors without script or WebGL. */
function Bars({ dots, stats }: { dots: Dots; stats: DotStats }) {
  const bins = 32;
  const rest = new Array<number>(bins).fill(0);
  const cut = new Array<number>(bins).fill(0);
  dots.best.forEach((b, i) => {
    const bin = Math.min(bins - 1, Math.floor(histogramScale(b, stats) * bins));
    (dots.counter[i] - b >= 1 ? cut : rest)[bin]++;
  });
  const tallest = Math.max(1, ...rest.map((v, i) => v + cut[i]));
  return (
    <div aria-hidden className="dots-bars">
      {rest.map((v, i) => (
        <span key={i}>
          <i style={{ height: `${(cut[i] / tallest) * 100}%`, background: "var(--stamp)" }} />
          <i style={{ height: `${(v / tallest) * 100}%`, background: "var(--ink)" }} />
        </span>
      ))}
    </div>
  );
}
