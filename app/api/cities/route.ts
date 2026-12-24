// Every city we serve, for the city dialog. Changes once a night.
import { getCities } from "@/lib/data/site";

export const dynamic = "force-dynamic"; // read at request time, cached by header

export async function GET() {
  return Response.json(await getCities(), { headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" } });
}
