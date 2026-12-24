// Fetch by hand.
//   npm run ingest                         → gift cards, offers, Delhi NCR today + tomorrow
//   npm run ingest -- --city mumbai --days 7
//   npm run ingest:bms                     → also BookMyShow (needs a real Chrome; Delhi NCR only, never run by cron)
import { bookableDays } from "../lib/format";
import { DEFAULT_CITY } from "../lib/data/cities";
import { refreshNow } from "../lib/live/refresh";
import { runJob } from "../lib/live/jobs";
import { persistResult } from "./persist";

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  const offers = await runJob("offers");
  console.log(offers.summary);

  const city = arg("city") ?? DEFAULT_CITY;
  const days = Math.min(7, Math.max(1, Number(arg("days")) || 2));
  for (const day of bookableDays().slice(0, days)) {
    const r = await refreshNow(city, day, { force: true });
    console.log(r ? `${r.city} ${day} ${r.ok ? "ok" : `FAILED ${r.error}`} shows=${r.shows} priced=${r.priced} ${Math.round(r.ms / 1000)}s` : `${city} ${day} skipped (unknown city, or being fetched)`);
  }

  if (process.argv.includes("--bms")) {
    const { scrapeBms } = await import("./bms-direct");
    const smoke = process.argv.includes("--bms-smoke");
    const res = await scrapeBms(smoke ? { dates: 2, maxMovies: 2, maxVenuesPerMovie: 6 } : {});
    const counts = await persistResult(res);
    console.log(`[BMS] movies=${counts.movies} cinemas=${counts.cinemas} shows=${counts.shows}`);
    if (Array.isArray(res.debug?.offersRaw)) {
      const { persistBmsOffers } = await import("./bms-offers");
      const oc = await persistBmsOffers(res.debug.offersRaw as never);
      console.log(`[BMS_OFFERS] ingested=${oc.ingested} unparsed=${oc.unparsed}`);
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
