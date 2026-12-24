"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Command as Cmdk } from "cmdk";
import { Search, X } from "lucide-react";
import { Command, CommandDialog, CommandEmpty, CommandItem, CommandList } from "@/components/ui/command";
import { SEARCH_EVENT } from "@/components/motion/events";
import { cleanPoster } from "@/components/home/poster-url";
import { useLazy } from "@/components/motion/use-lazy";
import type { FilmCard } from "@/lib/data/view-types";

export function MovieSearch({ city, cityName }: { city: string; cityName: string }) {
  const [open, setOpen] = useState(false);
  const [mac, setMac] = useState(false);
  const router = useRouter();
  const { data, failed, load } = useLazy<FilmCard[]>(`/api/search-films?city=${encodeURIComponent(city)}`);
  const films = data ?? [];
  useEffect(() => {
    if (open) load();
  }, [open, load]);

  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.userAgent));
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest?.("input, textarea, select, [contenteditable=true]");
      if ((e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        if (!typing && document.querySelector("[role=dialog]") && e.key === "/") return;
        e.preventDefault();
        setOpen(true);
      }
    };
    const show = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(SEARCH_EVENT, show);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(SEARCH_EVENT, show);
    };
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        onPointerEnter={load}
        onFocus={load}
        aria-haspopup="dialog"
        aria-label="Search films"
        className="inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-md border-2 border-ink/80 px-2 font-semibold transition-colors hover:bg-ink hover:text-on-ink md:px-3"
      >
        <Search aria-hidden className="size-5" />
        <kbd className="hidden font-sans text-sm font-semibold md:inline">{mac ? "⌘K" : "Ctrl K"}</kbd>
      </button>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Search films"
        description={`Films playing in ${cityName} this week`}
        className="top-[8svh] max-w-[calc(100%-1rem)] rounded-md! border-2 border-ink p-0 ring-0 sm:max-w-2xl"
      >
        <Command data-paper="black" className="rounded-none! p-0">
          <div className="flex items-center gap-3 border-b-2 border-ink px-4">
            <Search aria-hidden className="size-5 shrink-0" />
            <Cmdk.Input
              placeholder={`Film playing in ${cityName}`}
              className="h-16 w-full min-w-0 bg-transparent text-xl font-semibold outline-none placeholder:text-ink-soft"
            />
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close search"
              className="grid size-11 shrink-0 place-items-center rounded-md hover:bg-muted"
            >
              <X aria-hidden className="size-5" />
            </button>
          </div>
          <CommandList className="max-h-[min(30rem,70svh)] overscroll-contain p-2">
            <CommandEmpty className="px-4 py-10 text-base">
              {!data ? (
                failed ? (
                  <button type="button" onClick={load} className="min-h-11 font-bold underline">
                    The film list did not load. Try again
                  </button>
                ) : (
                  `Loading films in ${cityName}`
                )
              ) : films.length ? (
                `No film by that name is playing in ${cityName} this week.`
              ) : (
                `No shows listed for ${cityName} yet.`
              )}
            </CommandEmpty>
            {films.map((f) => (
              <CommandItem
                key={f.id}
                value={`${f.title} ${f.language ?? ""} ${f.id}`}
                onSelect={() => {
                  setOpen(false);
                  router.push(`/movies/${f.id}`);
                }}
                className="min-h-16 cursor-pointer gap-4 rounded-sm! px-3 py-2 data-selected:bg-bone data-selected:text-black"
              >
                <span className="relative block h-14 w-10 shrink-0 overflow-hidden rounded-[2px] bg-raised">
                  {f.posterUrl && <Image src={cleanPoster(f.posterUrl)} alt="" fill sizes="40px" className="object-cover" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="type-title block truncate text-xl">{f.title}</span>
                  <span className="block text-sm text-ink-soft group-data-selected/command-item:text-black">{f.language ?? "Language not listed"}</span>
                </span>
                <span className="shrink-0 text-sm font-semibold tabular-nums">
                  {f.showCount.toLocaleString("en-IN")} {f.showCount === 1 ? "show" : "shows"}
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
