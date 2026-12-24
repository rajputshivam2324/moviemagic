"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

/** The promo code itself is the button. `plain` is for a longer line of words. */
export function CopyCode({ code, className, plain }: { code: string; className?: string; plain?: boolean }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (state === "idle") return;
    const id = setTimeout(() => setState("idle"), 2500);
    return () => clearTimeout(id);
  }, [state]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setState("copied");
    } catch {
      setState("failed");
    }
  };

  return (
    <button
      type="button"
      onClick={copy}
      className={cn(
        "inline-flex min-h-11 max-w-full cursor-pointer items-center gap-2 rounded-md border-2 border-dashed border-ink bg-transparent px-3 text-left text-ink hover:bg-ink hover:text-on-ink",
        className,
      )}
    >
      <span className={cn("min-w-0 select-all", plain ? "py-1.5 text-base leading-snug font-bold" : "text-lg font-extrabold tracking-wide break-all")}>{code}</span>
      {state === "copied" ? <Check aria-hidden className="size-4 shrink-0" /> : <Copy aria-hidden className="size-4 shrink-0" />}
      <span className="text-sm font-semibold whitespace-nowrap" role="status">
        {state === "copied" ? "Copied" : state === "failed" ? "Select and copy" : "Copy"}
        {!plain && <span className="sr-only"> code</span>}
      </span>
    </button>
  );
}
