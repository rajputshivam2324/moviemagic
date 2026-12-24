// Polled by pages while data is loading or refreshing.
import { NextResponse, type NextRequest } from "next/server";
import { ensureFresh } from "@/lib/live/refresh";
import { getCityRow, DEFAULT_CITY } from "@/lib/data/cities";
import { bookableDays } from "@/lib/format";

export const maxDuration = 300; // a refresh started here finishes after the response

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const slug = q.get("city") ?? DEFAULT_CITY;
  if (!(await getCityRow(slug))) return NextResponse.json({ error: "unknown city" }, { status: 404 });
  const today = bookableDays();
  const day = q.get("day");
  // no day: the home page's window, today and tomorrow
  const days = day && today.includes(day) ? [day] : today.slice(0, 2);
  return NextResponse.json(await ensureFresh(slug, ...days), { headers: { "Cache-Control": "no-store" } });
}
