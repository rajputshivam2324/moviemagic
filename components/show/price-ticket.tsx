"use client";

// The payoff. A counter price, each saving as a stub that tears away, and what
// is left. The itemised lines stay on the ticket and add up to the total.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import NumberFlow, { type Format } from "@number-flow/react";
import { inr } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { FlowStack } from "@/lib/data/flow-types";
import { tidy, type Breakdown } from "./breakdown";
import { paperDust } from "./particles";
import s from "./show.module.css";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const INR: Format = { style: "currency", currency: "INR", maximumFractionDigits: 0 };
const subscribe = () => () => {};
// three or four stubs finish inside 1.6 s
const FIRST = 280;
const GAP = 280;
// the total finishes rolling about 1.3 s after the first stub
const ROLL = { duration: 450, easing: "ease-out" };

interface Saving {
  id: string;
  label: string;
  detail: string;
  amount: number;
}

function savingsOf(b: Breakdown, stack: FlowStack): Saving[] {
  const out: Saving[] = [];
  if (b.gift > 0 && stack.gc)
    out.push({ id: "gift", label: "Gift card", detail: `${stack.gc.vendor}, ${stack.gc.discountPct}% off`, amount: b.gift });
  if (b.offer > 0) {
    const instant = stack.offers.filter((o) => !o.kind.startsWith("CASHBACK"));
    const code = instant.find((o) => o.code)?.code;
    out.push({
      id: "offer",
      label: code && instant.length === 1 ? "Promo code" : "Offer",
      detail: instant.map((o) => tidy(o.name)).join(" and "),
      amount: b.offer,
    });
  }
  return out;
}

export function PriceTicket({
  choice,
  b,
  stack,
  seats,
  estimatedFee,
  estimated,
}: {
  /** changes whenever the picture should tear again */
  choice: string;
  b: Breakdown;
  stack: FlowStack;
  /** "2 seats" */
  seats: string;
  estimatedFee: boolean;
  /** the price or the fee was not read on this site */
  estimated: boolean;
}) {
  const savings = savingsOf(b, stack);
  const count = savings.length;

  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  /** how many stubs have torn off; null = nothing to animate */
  // kept with the choice it belongs to, so a new choice starts with whole stubs
  const [tear, setTear] = useState<{ choice: string; n: number | null }>({ choice, n: null });
  const torn = tear.choice === choice ? tear.n : tear.n === null && !hydrated ? null : 0;
  const lines = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const dust = useRef<ReturnType<typeof paperDust> | null>(null);
  // false only on the render that hydrates server HTML
  const clientRender = useRef(hydrated);
  // if a loaded page took long to wake up, the reader has already seen the answer
  const skip = useRef<boolean | null>(null);

  useIsoLayoutEffect(() => {
    const loaded = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    skip.current ??= !clientRender.current && performance.now() - (loaded?.responseEnd ?? 0) > 2500;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || !count || skip.current) {
      skip.current = false;
      setTear({ choice, n: null });
      return;
    }
    setTear({ choice, n: 0 });
    if (canvas.current) dust.current ??= paperDust(canvas.current);
    const timers = Array.from({ length: count }, (_, i) =>
      setTimeout(() => {
        setTear({ choice, n: i + 1 });
        const row = lines.current?.querySelectorAll<HTMLElement>("[data-saving]")[i];
        if (row && canvas.current) {
          dust.current?.burst(row.getBoundingClientRect().top - canvas.current.getBoundingClientRect().top);
        }
      }, FIRST + i * GAP),
    );
    return () => timers.forEach(clearTimeout);
  }, [choice, count]);

  useEffect(() => () => dust.current?.stop(), []);

  const done = torn === null ? count : torn;
  const instantLeft = savings.slice(0, done).reduce((n, x) => n + x.amount, 0);
  const shown = b.counter + b.fee - instantLeft;
  // cashback is not money off today, so it is never taken off the big number
  const saved = b.counter - b.payToday;
  const cashbackFrom = stack.offers.filter((o) => o.kind.startsWith("CASHBACK")).map((o) => tidy(o.name)).join(" and ");

  const row = (x: Saving, i: number) => (
    <div key={x.id} data-saving className={s.saving}>
      <dl className={s.line}>
        <dt>
          {x.label}
          {x.detail && <span>{x.detail}</span>}
        </dt>
        <dd className={s.minus}>&minus;{inr(x.amount)}</dd>
      </dl>
      {torn !== null && (
        <span aria-hidden key={choice} className={cn(s.stub, i < torn && s.gone)}>
          <span>{x.label}</span>
          <b>&minus;{inr(x.amount)}</b>
        </span>
      )}
    </div>
  );

  return (
    <div className={s.sum}>
      <canvas ref={canvas} aria-hidden className={s.dust} />
      <div ref={lines}>
        <dl className={s.line}>
          <dt>
            Full price
            <span>
              {seats}, with {estimatedFee ? "our estimate of the " : ""}booking fees
            </span>
          </dt>
          <dd>{inr(b.counter)}</dd>
        </dl>
        {b.fee > 0 && (
          <dl className={s.line}>
            <dt>
              Offer processing fee
              <span>Added by the booking site</span>
            </dt>
            <dd>+{inr(b.fee)}</dd>
          </dl>
        )}
        {savings.map((x, i) => row(x, i))}
      </div>

      <div className={s.cut} />

      <div className={s.total} style={{ "--chars": inr(b.counter).length } as React.CSSProperties}>
        <p className={s.totalLabel}>
          {b.cashback > 0 ? "You pay today" : "You pay"}
          {estimated ? ", by our estimate" : ""}
        </p>
        <p className={cn("type-price", s.big)} aria-hidden>
          {hydrated ? <NumberFlow value={shown} format={INR} locales="en-IN" transformTiming={ROLL} spinTiming={ROLL} /> : inr(b.payToday)}
        </p>
        <p className="sr-only" aria-live="polite" aria-atomic>
          You pay {inr(b.payToday)} for {seats}.{b.cashback > 0 ? ` ${inr(b.cashback)} comes back later.` : ""}
        </p>
        {saved > 0 && <p className={s.savedStamp}>You save {inr(saved)}</p>}
        {stack.gc && stack.payAtCheckout > 0 && (
          <p className={s.later}>
            {inr(stack.gc.cost)} to {stack.gc.vendor} and {inr(stack.payAtCheckout)} on the booking site.
          </p>
        )}
        {b.cashback > 0 && (
          <p className={s.later}>
            <b>{inr(b.cashback)} comes back later</b>, so the seats cost {inr(b.final)} in the end.
            {cashbackFrom && <span> {cashbackFrom}</span>}
          </p>
        )}
        {saved <= 0 && b.cashback <= 0 && <p className={s.noSaving}>No discount we know of beats the full price here.</p>}
      </div>
    </div>
  );
}
