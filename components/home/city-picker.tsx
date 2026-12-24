"use client";

import { useEffect, useState, useTransition } from "react";
import { Command as Cmdk } from "cmdk";
import { ChevronDown, MapPin, X } from "lucide-react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { CITY_EVENT } from "@/components/motion/events";
import { useLazy } from "@/components/motion/use-lazy";
import { setCity } from "@/lib/actions";
import type { CityOption } from "@/lib/data/view-types";

export function CityPicker({ current }: { current: CityOption }) {
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState<CityOption | null>(null);
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");

  // the list of some 700 cities is only fetched once someone reaches for it
  const { data, failed: listFailed, load } = useLazy<CityOption[]>("/api/cities");
  const cities = data ?? [];
  useEffect(() => {
    if (open) load();
  }, [open, load]);

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(CITY_EVENT, show);
    return () => window.removeEventListener(CITY_EVENT, show);
  }, []);

  const choose = (c: CityOption) => {
    setOpen(false);
    setQuery("");
    if (c.slug === current.slug) return;
    setNext(c);
    setFailed(false);
    start(async () => {
      try {
        const res = await setCity(c.slug);
        // the action revalidates, so the new prices arrive with its response
        if (!res.ok) setFailed(true);
      } catch {
        setFailed(true);
      }
    });
  };

  const az = [...cities].sort((a, b) => a.name.localeCompare(b.name, "en-IN"));
  // while typing, list each city once
  const groups: [string, CityOption[]][] = [
    ["Popular cities", query ? [] : cities.filter((c) => c.popular)],
    ["All cities, A to Z", az],
  ];
  const label = pending && next ? next.name : current.name;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        onPointerEnter={load}
        onFocus={load}
        aria-haspopup="dialog"
        aria-label={`City: ${label}. Change city`}
        aria-busy={pending}
        className="inline-flex h-11 min-w-0 items-center gap-1.5 rounded-md px-2 font-semibold transition-colors hover:bg-ink hover:text-on-ink aria-busy:animate-pulse"
      >
        <MapPin aria-hidden className="size-4 shrink-0 max-[400px]:hidden" />
        <span className="truncate border-b-[3px] border-dotted border-current leading-tight">{label}</span>
        <ChevronDown aria-hidden className="size-4 shrink-0" />
      </button>
      {/* a first visit to a city can take a while: say so where it cannot be missed */}
      <span aria-live="polite">
        {pending && next && (
          <span className="perf fixed inset-x-0 bottom-0 z-40 block bg-ink px-(--gutter) py-4 text-center text-lg font-bold text-on-ink">
            Getting prices for {next.name}. This can take a few seconds.
          </span>
        )}
      </span>
      {failed && (
        <span role="alert" className="text-sm font-semibold">
          Could not switch city. Try again.
        </span>
      )}
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Choose your city"
        description="Show prices for another city in India"
        className="top-[8svh] max-w-[calc(100%-1rem)] rounded-md! border-2 border-ink p-0 ring-0 sm:max-w-xl"
      >
        <Command
          data-paper="black"
          className="rounded-none! p-0"
          // plain text match: a name that starts with what was typed comes first
          filter={(_, search, keywords) => {
            const name = (keywords?.[0] ?? "").toLowerCase();
            const q = search.trim().toLowerCase();
            return name.startsWith(q) ? 1 : name.includes(q) ? 0.5 : 0;
          }}
        >
          <div className="flex items-center gap-3 border-b-2 border-ink px-4">
            <MapPin aria-hidden className="size-5 shrink-0" />
            <Cmdk.Input
              value={query}
              onValueChange={setQuery}
              placeholder="Search your city"
              className="h-16 w-full min-w-0 bg-transparent text-xl font-semibold outline-none placeholder:text-ink-soft"
            />
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close city list"
              className="grid size-11 shrink-0 place-items-center rounded-md hover:bg-muted"
            >
              <X aria-hidden className="size-5" />
            </button>
          </div>
          <CommandList className="max-h-[min(30rem,70svh)] overscroll-contain p-2">
            <CommandEmpty className="px-4 py-10 text-base">
              {data ? (
                "No city by that name yet."
              ) : listFailed ? (
                <button type="button" onClick={load} className="min-h-11 font-bold underline">
                  The city list did not load. Try again
                </button>
              ) : (
                "Loading cities"
              )}
            </CommandEmpty>
            {groups.map(([heading, list]) =>
              list.length ? (
                <CommandGroup key={heading} heading={heading}>
                  {list.map((c) => (
                    <CommandItem
                      key={c.slug}
                      value={`${heading} ${c.slug}`}
                      keywords={[c.name]}
                      onSelect={() => choose(c)}
                      data-checked={c.slug === current.slug}
                      className="min-h-12 cursor-pointer gap-3 rounded-sm! px-3 data-selected:bg-bone data-selected:text-black"
                    >
                      <span className="type-title flex-1 truncate text-xl">{c.name}</span>
                      {c.slug === current.slug && <span className="sr-only">current city</span>}
                      {c.cinemaCount > 0 && (
                        <span className="text-sm text-ink-soft tabular-nums group-data-selected/command-item:text-black">
                          {c.cinemaCount} {c.cinemaCount === 1 ? "cinema" : "cinemas"}
                        </span>
                      )}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null,
            )}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
