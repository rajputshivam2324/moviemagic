"use client";

import { Search } from "lucide-react";
import { openSearch } from "@/components/motion/events";

export function MoreFilms({ count }: { count: number }) {
  return (
    <button type="button" onClick={openSearch} className="np-more">
      <Search aria-hidden className="size-5" />
      Search all {count} films
    </button>
  );
}
