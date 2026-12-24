// Outbound link: the front page of the place the visitor chose. No stored URL is
// ever a destination.
import { after } from "next/server";
import { showCinema, recordClick } from "@/lib/data/writes";
import { mediumsFor } from "@/lib/data/mediums";

const redirect = (location: string) =>
  new Response(null, {
    status: 302,
    headers: { Location: location, "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex", "Cache-Control": "no-store" },
  });

// the visitor is sent on first; after() keeps the function alive until the click is stored
function logAfterwards(showId: string, channel: string): void {
  const write = () => recordClick(showId, channel).catch((e) => console.error("[go] click not logged:", e));
  try {
    after(write);
  } catch {
    void write(); // no request context (tests)
  }
}

export async function GET(req: Request, { params }: { params: Promise<{ showId: string }> }) {
  const { showId } = await params;
  const cinema = await showCinema(showId);
  const on = new URL(req.url).searchParams.get("on");
  const medium = cinema && mediumsFor(cinema).find((m) => m.id === on);
  if (!medium) return redirect("/");
  logAfterwards(showId, medium.id);
  return redirect(medium.url);
}
