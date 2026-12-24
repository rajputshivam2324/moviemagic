"use client";

import { useState, useTransition } from "react";
import { reportPrice } from "@/lib/actions";
import { inr } from "@/lib/format";
import type { MediumId } from "@/lib/data/flow-types";
import s from "./show.module.css";

/** "Booked it? What did you pay?" Real totals are how the estimates get checked. */
export function ReportPrice({
  showId,
  seats,
  offerIds,
  expected,
  medium,
}: {
  showId: string;
  seats: number;
  offerIds: string[];
  expected: number;
  medium: MediumId;
}) {
  const [total, setTotal] = useState("");
  const [error, setError] = useState<string | null>(null);
  // what we expected when it was sent: counting the offer as used can change the price on screen
  const [sent, setSent] = useState<{ value: number; expected: number; usedOffer: boolean } | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = Number(total.replace(/[,₹\s]/g, ""));
    if (!total.trim() || !Number.isInteger(value) || value < 0) {
      setError("Enter the total in whole rupees, for example 640.");
      return;
    }
    setError(null);
    start(async () => {
      try {
        const res = await reportPrice({ showId, total: value, seats, offerIds, medium });
        if (res.ok) setSent({ value, expected, usedOffer: offerIds.length > 0 });
        else setError(res.error);
      } catch {
        setError("That did not send. Check your connection and try again.");
      }
    });
  };

  return (
    <section className={s.report} aria-labelledby="report-title">
      <h2 id="report-title" className="type-title text-[2rem]">
        Booked it?
      </h2>
      {sent !== null ? (
        <p role="status" className="text-lg font-semibold">
          Thank you. We noted {inr(sent.value)}
          {sent.value === sent.expected ? ", which matches what we expected." : `; we expected ${inr(sent.expected)}, and the difference helps us correct it.`}
          {sent.usedOffer ? " We have counted the offer as used this month." : ""}
        </p>
      ) : (
        <form onSubmit={submit} noValidate>
          <label htmlFor="paid" className="font-semibold">
            What did you pay in total for {seats} {seats === 1 ? "seat" : "seats"}?
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            <span className={s.money}>
              <span aria-hidden>₹</span>
              <input
                id="paid"
                inputMode="numeric"
                autoComplete="off"
                value={total}
                onChange={(e) => setTotal(e.target.value)}
                aria-invalid={!!error}
                aria-describedby={error ? "paid-error" : undefined}
              />
            </span>
            <button type="submit" disabled={pending} className={s.button}>
              {pending ? "Sending" : "Send what I paid"}
            </button>
          </div>
          {error && (
            <p id="paid-error" role="alert" className="mt-2 text-xl font-bold text-stamp">
              {error}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
