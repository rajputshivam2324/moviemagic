// The places that sell this show, side by side, for the seats picked.
import { inr } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { FlowStack, Medium, MediumId } from "@/lib/data/flow-types";
import { tidy } from "./breakdown";
import s from "./show.module.css";

export interface MediumQuote {
  medium: Medium;
  counter: number;
  best: FlowStack;
}

export function Mediums({
  quotes,
  cheapest,
  selected,
  onSelect,
}: {
  quotes: MediumQuote[];
  cheapest: MediumId;
  selected: MediumId;
  onSelect: (id: MediumId) => void;
}) {
  // places we know sell this cinema come first, cheapest first
  const order = [...quotes].sort(
    (a, b) => Number(b.medium.confirmed) - Number(a.medium.confirmed) || a.best.effectiveLater - b.best.effectiveLater || a.best.outNow - b.best.outNow,
  );
  return (
    <fieldset className={s.mediums}>
      <legend className="type-title text-[2.25rem]">Where to book</legend>
      <div className={s.mediumRow}>
        {order.map(({ medium: m, best }) => (
          <label key={m.id} className={s.medium}>
            <input type="radio" name="place" className="sr-only" checked={selected === m.id} onChange={() => onSelect(m.id)} />
            <span className={s.mediumCard}>
              <span className={s.mediumName}>
                {m.label}
                {m.id === cheapest && quotes.length > 1 && <em>Best checked price</em>}
              </span>
              <span className={cn("type-price", s.mediumPrice)}>{inr(best.outNow)}</span>
              {best.cashbackLater > 0 && <span className={s.mediumFine}>today, {inr(best.cashbackLater)} comes back later</span>}
              <span className={s.mediumHow}>{best.summary === "Counter price" ? "Full price" : tidy(best.summary)}</span>
              <span className={s.mediumFine}>
                {[
                  m.counter ? "Extra option, in person" : !m.confirmed && `If ${m.label} lists this show`,
                  m.noGiftCard && "No PVR gift cards here",
                  m.priceIsEstimate && m.feeIsEstimate ? "Price and fee are estimates" : m.priceIsEstimate ? "Price is an estimate" : m.feeIsEstimate && "Fee is an estimate",
                ]
                  .filter(Boolean)
                  .join(". ")}
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
