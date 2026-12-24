"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { openSearch } from "@/components/motion/events";

/** Looks like the field it opens. A link underneath, so it still goes
 *  somewhere without JavaScript. */
export function SearchField({ cityName }: { cityName: string }) {
  const [mac, setMac] = useState(false);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.userAgent)), []);
  return (
    <a
      href="#films"
      role="button"
      aria-haspopup="dialog"
      onClick={(e) => {
        e.preventDefault();
        openSearch();
      }}
      onKeyDown={(e) => {
        if (e.key === " ") {
          e.preventDefault();
          openSearch();
        }
      }}
      className="hero-search"
    >
      <Search aria-hidden className="size-6 shrink-0" />
      <span className="min-w-0 flex-1 truncate">Search a film in {cityName}</span>
      <kbd aria-hidden className="hero-search-kbd">
        {mac ? "⌘K" : "Ctrl K"}
      </kbd>
    </a>
  );
}
