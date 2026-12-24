import Image from "next/image";
import Link from "next/link";
import { CardBody, CardContainer, CardItem } from "@/components/ui/3d-card";
import { Rupees } from "@/components/motion/number";
import { inr } from "@/lib/format";
import type { CityOption, FilmCard, Freshness } from "@/lib/data/view-types";
import { cleanPoster, isPortrait, tiny } from "./poster-url";
import { MoreFilms } from "./more-films";
import "./sections.css";

const POSTERS = 8;
const BOARD = 24;

export function NowPlaying({ films, city, freshness }: { films: FilmCard[]; city: CityOption; freshness: Freshness }) {
  const sorted = [...films].sort((a, b) => b.showCount - a.showCount);
  const top = sorted.slice(0, POSTERS);
  const board = sorted.slice(POSTERS, POSTERS + BOARD);

  return (
    <section id="films" data-paper="black" className="np wrap" aria-labelledby="films-title">
      <h2 id="films-title" className="type-poster np-title">
        Now playing <span className="np-title-city">in {city.name}</span>
      </h2>

      {!top.length ? (
        <Empty city={city} freshness={freshness} />
      ) : (
        <>
        <Opener film={top[0]} />
        <ul className="np-grid" data-few={top.length < 5 || undefined}>
          {top.slice(1).map((f, i) => (
            <li key={f.id} className={`np-item np-${i + 1}`}>
              <Film film={f} rank={i + 1} />
            </li>
          ))}
        </ul>
        </>
      )}

      {board.length > 0 && (
        <>
          <h3 className="type-title np-also">Also showing</h3>
          <ul className="np-board">
            {board.map((f) => (
              <li key={f.id}>
                <Link href={`/movies/${f.id}`} className="np-row">
                  <span className="np-row-title">{f.title}</span>
                  <span className="np-row-meta">
                    {f.language ? `${f.language}, ` : ""}
                    {f.showCount} {f.showCount === 1 ? "show" : "shows"}
                  </span>
                  <span className="np-row-price type-price">{f.from != null ? `2 from ${inr(f.from)}` : "Showtimes"}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      {sorted.length > POSTERS + BOARD && <MoreFilms count={sorted.length} />}
    </section>
  );
}

function meta(film: FilmCard) {
  return `${film.language ? `${film.language} · ` : ""}${film.showCount.toLocaleString("en-IN")} ${film.showCount === 1 ? "show" : "shows"} · ${film.cinemaCount} ${film.cinemaCount === 1 ? "cinema" : "cinemas"}`;
}

/** the price lives under the picture, never on it */
function Price({ film }: { film: FilmCard }) {
  if (film.from == null) return null;
  return (
    <span className="np-price">
      <span>2 from</span>
      <Rupees value={film.from} className="type-price np-price-num" />
      {film.counter != null && film.counter > film.from && <s>{inr(film.counter)}</s>}
    </span>
  );
}

/** The film with the most shows takes the whole screen. */
function Opener({ film }: { film: FilmCard }) {
  const src = isPortrait(film.posterUrl) ? cleanPoster(film.posterUrl) : film.posterUrl;
  return (
    <Link href={`/movies/${film.id}`} className="np-opener">
      {src && (
        <span aria-hidden className="np-opener-flood">
          {/* a few dozen pixels stretched: soft without a filter to re-rasterise */}
          <img src={tiny(src)} alt="" loading="lazy" decoding="async" />
        </span>
      )}
      <span className="np-opener-words">
        <span className="np-opener-title type-poster">{film.title}</span>
        <span className="np-meta">{meta(film)}</span>
        <Price film={film} />
      </span>
      {src && (
        <span className="np-opener-art">
          <Image src={src} alt="" fill sizes="(min-width: 900px) 45vw, 92vw" className="object-cover" />
        </span>
      )}
    </Link>
  );
}

function Film({ film, rank }: { film: FilmCard; rank: number }) {
  const art = isPortrait(film.posterUrl) ? (
    <span className="np-art">
      <Image
        src={cleanPoster(film.posterUrl)}
        alt=""
        fill
        sizes={rank < 3 ? "(min-width: 900px) 42vw, 46vw" : "(min-width: 900px) 25vw, 46vw"}
        className="object-cover"
      />
    </span>
  ) : (
    <span data-paper="bone" className="np-art np-type">
      {film.posterUrl && (
        <span className="np-still">
          <Image src={film.posterUrl} alt="" fill sizes="(min-width: 900px) 30vw, 46vw" className="object-cover" />
        </span>
      )}
      <span aria-hidden className="np-type-title type-poster">
        {film.title}
      </span>
      <span aria-hidden className="perf np-type-foot">
        <span>{film.language ?? "Now showing"}</span>
      </span>
    </span>
  );

  return (
    <Link href={`/movies/${film.id}`} className="np-link">
      {rank < 3 ? (
        <CardContainer containerClassName="py-0 w-full" className="w-full motion-reduce:!transform-none">
          <CardBody className="relative h-auto w-full">
            <CardItem translateZ={30} className="w-full">
              {art}
            </CardItem>
          </CardBody>
        </CardContainer>
      ) : (
        art
      )}
      <span className="np-caption">
        <span className="np-name type-title">{film.title}</span>
        <span className="np-meta">{meta(film)}</span>
        <Price film={film} />
      </span>
    </Link>
  );
}

function Empty({ city, freshness }: { city: CityOption; freshness: Freshness }) {
  if (freshness.state === "loading" || freshness.state === "refreshing")
    return (
      <div className="np-waiting">
        <p className="np-empty-text">Getting today&apos;s shows for {city.name}. Posters appear here when they arrive.</p>
        <div aria-hidden className="np-blank-row">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="np-blank" style={{ animationDelay: `${i * 180}ms` }} />
          ))}
        </div>
      </div>
    );
  return (
    <p className="np-empty-text">
      {freshness.state === "failed"
        ? `We could not get the film list for ${city.name}. Use Try again above.`
        : freshness.state === "old" && !freshness.checkedAt
          ? `We have not collected films for ${city.name} yet.`
          : `No films are listed in ${city.name} today.`}
    </p>
  );
}
