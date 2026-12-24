import { memo } from "react";
import "./motion.css";

/** A count that rolls up like an odometer. Each digit is a strip moved with
 *  `transform`, so it costs nothing on the main thread. The server renders the
 *  final value; a parent decides when the strips rest at zero (see dots.css). */
export const Roll = memo(function Roll({ value, rupees = false }: { value: number; rupees?: boolean }) {
  const text = `${rupees ? "₹" : ""}${Math.round(value).toLocaleString("en-IN")}`;
  return (
    <span className="roll">
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {[...text].map((c, i) =>
          /\d/.test(c) ? (
            <span key={text.length - i} className="roll-digit">
              <span className="roll-strip" style={{ "--d": c, "--i": i } as React.CSSProperties}>
                {"0123456789".split("").map((n) => (
                  <span key={n}>{n}</span>
                ))}
              </span>
            </span>
          ) : (
            <span key={text.length - i} className="roll-mark">
              {c}
            </span>
          ),
        )}
      </span>
    </span>
  );
});
