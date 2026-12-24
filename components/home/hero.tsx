import { KineticLines } from "@/components/motion/kinetic-lines";
import { Split } from "@/components/motion/split";
import type { HomeData } from "@/lib/data/view-types";
import { FreshnessLine, RetryButton } from "./freshness";
import { HeroStage } from "./hero-stage";
import { cleanPoster, isPortrait } from "./poster-url";
import { SearchField } from "./triggers";
import "./hero.css";

export function Hero({ data }: { data: HomeData }) {
  const { city, freshness } = data;
  const reel = [...data.films]
    .filter((f) => isPortrait(f.posterUrl))
    .sort((a, b) => b.showCount - a.showCount)
    .slice(0, 6)
    .map((f) => ({ ...f, posterUrl: cleanPoster(f.posterUrl!) }));

  const middle = (
    <>
      <KineticLines className="hero-type">
        <h1 className="kl-intro">
          <span className="sr-only">Same seat. Smaller price.</span>
          <span aria-hidden className="type-poster hero-line hero-line1" data-kline data-min="75" data-max="125">
            <Split text="Same seat." bare />
          </span>
          <span aria-hidden className="hero-second">
            <span className="type-poster hero-line hero-line2" data-kline data-min="75" data-max="80">
              <Split text="Smaller" start={10} bare />
            </span>
            <span className="type-poster hero-line hero-line3" data-kline data-min="75" data-max="80">
              <Split text="price." start={17} bare />
            </span>
          </span>
        </h1>
      </KineticLines>
      <SearchField cityName={city.name} />
    </>
  );

  return (
    <section data-paper="black" className="hero">
      <div className="hero-box">
        {reel.length ? <HeroStage films={reel}>{middle}</HeroStage> : <Waiting data={data}>{middle}</Waiting>}
        <FreshnessLine slug={city.slug} cityName={city.name} freshness={freshness} className="hero-status" />
      </div>
    </section>
  );
}

/** Nothing to project yet: a blank screen and an honest sentence. */
function Waiting({ data, children }: { data: HomeData; children: React.ReactNode }) {
  const { city, freshness, films } = data;
  const loading = freshness.state === "loading" || freshness.state === "refreshing";
  const title = loading
    ? `Getting today's shows for ${city.name}`
    : freshness.state === "failed"
      ? `We could not fetch ${city.name}`
      : films.length
        ? `${films.length} films in ${city.name} this week`
        : freshness.state === "old" && !freshness.checkedAt
          ? `We do not have ${city.name} yet`
        : `No shows listed in ${city.name} today`;
  const body = loading
    ? "The booking sites take a little time to answer. This page fills in by itself."
    : freshness.state === "failed"
      ? "The booking sites did not answer. Try again, or pick another city."
      : films.length
        ? "Their posters have not been listed yet. The films are below."
        : freshness.state === "old" && !freshness.checkedAt
          ? "Pick another city: the biggest ones are collected every few hours."
        : "Pick another city, or check back later today.";
  return (
    <>
      <div className="hero-screen">
        <div className="hero-screen-box hero-blank" data-loading={loading || undefined}>
          <p className="type-poster">{loading ? "Rolling soon" : "Screen dark"}</p>
        </div>
      </div>
      {children}
      <div className="hero-film">
        <div>
          <p className="type-title hero-film-title">{title}</p>
          <p className="font-medium">{body}</p>
          {freshness.state === "failed" && <RetryButton compact />}
        </div>
      </div>
    </>
  );
}
