// Which seats are free for one show, as District reports it.
import { getSeatMap } from "@/lib/live/seats";

export const maxDuration = 30; // the collector may be starting up

// Browsers keep nothing. Vercel's CDN keeps a fresh map for a minute, so a busy show
// costs one lookup a minute; the page shows the map's own age. Failures are not kept.
const reply = (body: unknown, status = 200, share = false) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...(share && { "Vercel-CDN-Cache-Control": "public, s-maxage=60" }) },
  });

export async function GET(_req: Request, { params }: { params: Promise<{ showId: string }> }) {
  const result = await getSeatMap((await params).showId);
  return result ? reply(result, 200, result.state === "ok" && !result.saved) : reply({ state: "unavailable", reason: "not-offered" }, 404);
}
