import { RowSkeletons } from "@/components/film/skeletons";
import s from "@/components/film/film.module.css";
import { RevealWithoutScript } from "@/components/show/reveal-without-script";

export default function Loading() {
  return (
    <>
    <RevealWithoutScript />
    <div data-skeleton data-paper="black" className="min-h-screen pb-20">
      <div aria-hidden className={s.band}>
        <div className={`wrap ${s.hero}`}>
          <span className={`${s.heroTitle} ${s.bone}`} style={{ height: "clamp(5rem, 16vw, 14rem)", width: "70%" }} />
          <span className={`${s.poster} ${s.bone}`} style={{ aspectRatio: "2 / 3" }} />
          <span className={`${s.meta} ${s.bone}`} style={{ height: "1.5rem", width: "60%" }} />
          <span className={`${s.deal} ${s.bone}`} style={{ height: "4rem", maxWidth: "32rem" }} />
        </div>
      </div>
      <div className="wrap grid pt-5">
        <RowSkeletons label="Getting shows and prices" />
      </div>
    </div>
    </>
  );
}
