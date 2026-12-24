"use client";

import Link from "next/link";
import { useState } from "react";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { X } from "lucide-react";

export function MobileMenu({
  links,
  auth,
  children,
}: {
  links: { href: string; label: string }[];
  auth: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        aria-label="Menu"
        className="grid size-11 place-items-center rounded-md border-2 border-ink/80 md:hidden"
      >
        {children}
      </SheetTrigger>
      <SheetContent data-paper="bone" side="top" showCloseButton={false} className="gap-0 border-0 p-5">
        <SheetTitle className="sr-only">Menu</SheetTitle>
        <SheetDescription className="sr-only">Site pages</SheetDescription>
        <div className="flex justify-end">
          <SheetClose aria-label="Close menu" className="grid size-11 place-items-center rounded-md border-2 border-ink">
            <X aria-hidden className="size-5" />
          </SheetClose>
        </div>
        <nav aria-label="Main" className="flex flex-col">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              onClick={() => setOpen(false)}
              className="type-poster perf py-5 text-6xl first:border-0"
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="pt-4">{auth}</div>
      </SheetContent>
    </Sheet>
  );
}
