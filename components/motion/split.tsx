import "./motion.css";

/** Splits a word into letters for width animation. The visible letters are
 *  hidden from screen readers; the full text is read once. */
export function Split({
  text,
  className,
  start = 0,
  bare = false,
}: {
  text: string;
  className?: string;
  start?: number;
  /** the full text is already provided by the parent */
  bare?: boolean;
}) {
  return (
    <span className={className}>
      {!bare && <span className="sr-only">{text}</span>}
      <span aria-hidden className="whitespace-nowrap">
        {[...text].map((c, i) => (
          <span key={i} className="kl" style={{ "--i": start + i } as React.CSSProperties}>
            {c}
          </span>
        ))}
      </span>
    </span>
  );
}
