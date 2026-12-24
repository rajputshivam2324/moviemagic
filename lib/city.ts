// Server only: which city the visitor picked, from the mm_city cookie.
import { cookies } from "next/headers";
import { getCityRow, DEFAULT_CITY } from "./data/cities";

export const CITY_COOKIE = "mm_city";

export async function readCity(): Promise<string> {
  const slug = (await cookies()).get(CITY_COOKIE)?.value;
  return slug && (await getCityRow(slug)) ? slug : DEFAULT_CITY;
}
