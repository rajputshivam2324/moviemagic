"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Pause, Play, SkipForward } from "lucide-react";
import { Rupees } from "@/components/motion/number";
import { useReducedMotion } from "@/components/motion/use-media";
import { inr } from "@/lib/format";
import type { FilmCard } from "@/lib/data/view-types";
import { LiquidBackdrop } from "./liquid-backdrop";
import { tiny } from "./poster-url";

const EVERY = 5600;

/** The picture, the film on it and its price. `children` (headline and search)
 *  sit between the two and are rendered on the server. */
export function HeroStage({ films, children }: { films: FilmCard[]; children: React.ReactNode }) {
  const [at, setAt] = useState(0);
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const [live, setLive] = useState(false);
  const reduced = useReducedMotion();
  const screen = useRef<HTMLDivElement>(null);

  const index = at < films.length ? at : 0;
  const film = films[index];
  const many = films.length > 1;

  useEffect(() => {
    if (!many || paused || held || reduced) return;
    const t = setInterval(() => {
      if (!document.hidden && window.scrollY < 8) setAt((i) => (i + 1) % films.length);
    }, EVERY);
    return () => clearInterval(t);
  }, [many, paused, held, reduced, films.length]);

  const saving = film.from != null && film.counter != null ? film.counter - film.from : 0;
  const hold = {
    onPointerEnter: () => setHeld(true),
    onPointerLeave: () => setHeld(false),
    onFocus: () => setHeld(true),
    onBlur: () => setHeld(false),
  };
  const control = "grid size-11 place-items-center rounded-md hover:bg-ink hover:text-on-ink";

  return (
    <>
      <LiquidBackdrop
        posters={films.map((f) => f.posterUrl!)}
        index={index}
        paused={paused}
        frame={screen}
        onLive={setLive}
        still={
          <img src={tiny(film.posterUrl!)} alt="" className="hero-flood" />
        }
      />
      <div className="hero-screen">
        <div ref={screen} className="hero-screen-box">
          <Link href={`/movies/${film.id}`} aria-label={`${film.title}: see showtimes`} className="block size-full">
            <span className="hero-still" style={{ visibility: live ? "hidden" : "visible" }}>
              <Image
                src={film.posterUrl!}
                alt=""
                fill
                priority={index === 0}
                sizes="(min-width: 900px) 44vw, 80vw"
                className="object-cover object-[50%_25%]"
              />
            </span>
          </Link>
        </div>
      </div>

      {children}

      <div className="hero-film" {...hold}>
        <Link href={`/movies/${film.id}`} className="group min-w-0">
          <span className="type-title hero-film-title underline-offset-4 group-hover:underline">{film.title}</span>
          <span className="hero-film-price">
            {film.from != null ? (
              <>
                <span>2 seats from</span>
                <Rupees value={film.from} className="type-price" />
                {saving > 0 && (
                  <>
                    <s>
                      <span className="sr-only">full price </span>
                      {inr(film.counter!)}
                    </s>
                    <span className="hero-save">Save {inr(saving)}</span>
                  </>
                )}
              </>
            ) : (
              <span>See showtimes</span>
            )}
          </span>
        </Link>
        {many && (
          <div className="flex shrink-0 items-center">
            {!reduced && (
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? "Play the film reel" : "Pause the film reel"}
                className={control}
              >
                {paused ? <Play aria-hidden className="size-4" /> : <Pause aria-hidden className="size-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => setAt((index + 1) % films.length)}
              aria-label={`Next film, ${index + 1} of ${films.length} showing`}
              className={control}
            >
              <SkipForward aria-hidden className="size-4" />
            </button>
          </div>
        )}
      </div>
    </>
  );
}
