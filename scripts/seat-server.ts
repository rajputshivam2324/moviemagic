// The collector's seat map service: the hosted site asks it for one show's map when
// a visitor opens that show. Only show ids from our database are read, within the
// hourly seat budget. POST /seats/<show id>, Authorization: Bearer <CRON_SECRET>
import "./cjs-require";
import { createServer } from "node:http";
import { cronAllowed } from "../lib/cron-auth";
import { getSeatMap } from "../lib/live/seats";

if (!process.env.CRON_SECRET) throw new Error("CRON_SECRET is not set");

createServer(async (req, res) => {
  const reply = (status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };
  try {
    if (!cronAllowed(req.headers.authorization ?? null, process.env.CRON_SECRET)) return reply(401, { error: "unauthorised" });
    const showId = req.method === "POST" && /^\/seats\/([A-Za-z0-9-]{1,64})$/.exec(req.url ?? "")?.[1];
    const result = showId ? await getSeatMap(showId) : null;
    return result ? reply(200, result) : reply(404, { error: "not found" });
  } catch (e) {
    console.error(`[seat-server] ${e instanceof Error ? e.message : e}`);
    return reply(500, { error: "failed" });
  }
}).listen(Number(process.env.PORT ?? 8080));
