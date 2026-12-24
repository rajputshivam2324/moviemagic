import Link from "next/link";

export default function FilmNotFound() {
  return (
    <div data-paper="black" className="min-h-[80vh] pt-8 pb-20">
      <div className="wrap">
        <div data-paper="bone" className="torn grid justify-items-start gap-5 rounded-t-md px-6 pt-8 pb-12 sm:px-10">
        <h1 className="type-poster text-[clamp(3.5rem,11vw,9rem)] uppercase">No such film</h1>
        <p className="max-w-prose text-lg font-semibold">It may have finished its run, or the link is wrong.</p>
        <Link href="/" className="inline-flex min-h-12 items-center rounded-md bg-ink px-5 font-bold text-on-ink">
          See films showing now
        </Link>
        </div>
      </div>
    </div>
  );
}
