"use client";

import { startTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function SiteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  // reset alone re-renders the failed payload; ask the server for a new one too
  const retry = () =>
    startTransition(() => {
      router.refresh();
      reset();
    });
  return (
    <div data-paper="black" className="min-h-[80vh] pt-8 pb-20">
      <div className="wrap">
        <div data-paper="bone" className="torn grid justify-items-start gap-5 rounded-t-md px-6 pt-8 pb-12 sm:px-10">
        <h1 className="type-poster text-[clamp(3.5rem,11vw,9rem)] uppercase">The reel snapped</h1>
        <p className="max-w-prose text-lg font-semibold" role="alert">
          Something went wrong while loading this page. Nothing was booked or paid. Try again, or start from the films.
        </p>
        {error.digest && <p className="text-sm">Error reference {error.digest}</p>}
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={retry} className="min-h-12 cursor-pointer rounded-md bg-ink px-5 font-bold text-on-ink">
            Try again
          </button>
          <Link href="/" className="inline-flex min-h-12 items-center rounded-md border-2 border-ink px-5 font-bold">
            See films
          </Link>
        </div>
        </div>
      </div>
    </div>
  );
}
