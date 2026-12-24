"use client";

import NumberFlow from "@number-flow/react";

/** Rupees that roll when they change. Indian digit grouping. */
export function Rupees({ value, className }: { value: number; className?: string }) {
  return (
    <NumberFlow
      className={className}
      value={Math.round(value)}
      locales="en-IN"
      format={{ style: "currency", currency: "INR", maximumFractionDigits: 0 }}
    />
  );
}
