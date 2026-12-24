// Which seats are free for one show, as District reports it.
import { getSeatMap } from "@/lib/live/seats";

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(_req: Request, { params }: { params: Promise<{ showId: string }> }) {
  const result = await getSeatMap((await params).showId);
  return result ? reply(result) : reply({ state: "unavailable", reason: "not-offered" }, 404);
}
