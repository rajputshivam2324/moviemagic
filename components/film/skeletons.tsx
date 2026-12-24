import s from "./film.module.css";

/** Blank tickets in the shape of cinema rows, with one honest sentence. */
export function RowSkeletons({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label}>
      <ul aria-hidden className={`${s.sheet} torn`}>
        {[0, 1, 2, 3, 4].map((i) => (
          <li key={i} className={s.row}>
            <div className="grid gap-2">
              <span className={s.bone} style={{ width: "70%", height: "1.25rem" }} />
              <span className={s.bone} style={{ width: "45%", height: "2.5rem" }} />
              <span className={s.bone} style={{ width: "60%", height: "0.875rem" }} />
            </div>
            <div className={s.chips}>
              {[0, 1, 2, 3, 4].slice(0, 5 - (i % 3)).map((n) => (
                <span key={n} className={s.bone} style={{ width: "5.5rem", height: "3.25rem" }} />
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
