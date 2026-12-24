// Films showing in one city, for the search dialog.
import { getSearchFilms } from "@/lib/data/site";
import { getCityRow } from "@/lib/data/cities";

export async function GET(req: Request) {
  const city = new URL(req.url).searchParams.get("city") ?? "";
  if (!(await getCityRow(city))) return Response.json({ error: "unknown city" }, { status: 404 });
  return Response.json(await getSearchFilms(city), { headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=900" } });
}
