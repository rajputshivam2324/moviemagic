import Link from "next/link";
import { headers } from "next/headers";

/** The film page the visitor came from, if that is where the dead link was. */
async function cameFrom(): Promise<string | null> {
  try {
    const url = new URL((await headers()).get("referer") ?? "");
    if (!/^\/movies\/[a-z0-9-]+$/.test(url.pathname)) return null;
    const keep = new URLSearchParams();
    for (const key of ["city", "qty"]) {
      const value = url.searchParams.get(key);
      if (value) keep.set(key, value);
    }
    return keep.size ? `${url.pathname}?${keep}` : url.pathname;
  } catch {
    return null;
  }
}

export default async function ShowNotFound() {
  const film = await cameFrom();
  return (
    <div data-paper="black" className="min-h-[80vh] pt-8 pb-20">
      <div className="wrap">
        <div data-paper="bone" className="torn grid justify-items-start gap-5 rounded-t-md px-6 pt-8 pb-12 sm:px-10">
        <h1 className="type-poster text-[clamp(3.5rem,11vw,9rem)] uppercase">No price for this show</h1>
        <p className="max-w-prose text-lg font-semibold">
          It may have started, the cinema may have changed its schedule, or the booking site has not given us its price yet.
        </p>
        <Link href={film ?? "/"} className="inline-flex min-h-12 items-center rounded-md bg-ink px-5 font-bold text-on-ink">
          {film ? "See the next shows" : "Find the film"}
        </Link>
        </div>
      </div>
    </div>
  );
}
