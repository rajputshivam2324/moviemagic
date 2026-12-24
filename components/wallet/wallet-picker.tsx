"use client";

// Tick what you hold. Picked products drop into the pocket; only their names
// are saved, in a cookie on this device.
import { useDeferredValue, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, Search, X } from "lucide-react";
import { saveWallet } from "@/lib/actions";
import { cn } from "@/lib/utils";
import type { InstrumentGroup, Wallet } from "@/lib/data/view-types";
import s from "./wallet.module.css";

type Kind = InstrumentGroup["kind"];
type Picks = Record<Kind, string[]>;
const SECTIONS: { kind: Kind; title: string; hint: string }[] = [
  { kind: "cards", title: "Bank cards", hint: "Debit or credit. Pick the product name printed on the card." },
  { kind: "wallets", title: "Payment apps", hint: "Apps you can pay with." },
  { kind: "memberships", title: "Memberships", hint: "Paid or loyalty programmes you belong to." },
];
const BONE = { background: "var(--bone)", color: "var(--black)" };
const PANEL = { background: "var(--panel)", color: "var(--bone)", borderColor: "var(--bone)" };
const RED = { background: "var(--red)", color: "var(--black)" };
const subscribe = () => () => {};

export function WalletPicker({
  groups,
  initial,
  header,
}: {
  groups: InstrumentGroup[];
  initial: Pick<Wallet, "cards" | "memberships" | "wallets" | "spendGateMet">;
  header: React.ReactNode;
}) {
  const [picks, setPicks] = useState<Picks>({ cards: initial.cards, wallets: initial.wallets, memberships: initial.memberships });
  const [spend, setSpend] = useState(initial.spendGateMet);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"clean" | "dirty" | "saved" | "error">("clean");
  const [pending, start] = useTransition();
  const still = useReducedMotion();
  const live = useSyncExternalStore(subscribe, () => true, () => false);
  const needle = useDeferredValue(query).trim().toLowerCase();

  const toggle = (kind: Kind, id: string) => {
    setPicks((p) => ({ ...p, [kind]: p[kind].includes(id) ? p[kind].filter((x) => x !== id) : [...p[kind], id] }));
    setStatus("dirty");
  };

  const save = () =>
    start(async () => {
      try {
        await saveWallet({ ...picks, spendGateMet: spend });
        setStatus("saved");
      } catch {
        setStatus("error");
      }
    });

  const picked = groups.flatMap((g) =>
    g.items
      .filter((i) => picks[g.kind].includes(i.id))
      .map((i) => ({
        key: `${g.kind}:${i.id}`,
        kind: g.kind,
        id: i.id,
        // "Rubyx" means little in a pocket without its bank
        name: g.kind === "cards" && !i.label.toLowerCase().includes(g.name.toLowerCase()) ? `${g.name} ${i.label}` : i.label,
      })),
  );

  const sections = SECTIONS.map((section) => ({
    ...section,
    groups: groups
      .filter((g) => g.kind === section.kind)
      .map((g) => ({
        ...g,
        items: needle ? g.items.filter((i) => `${g.name} ${i.label}`.toLowerCase().includes(needle)) : g.items,
      }))
      .filter((g) => g.items.length),
  })).filter((section) => section.groups.length);

  const saveLabel = pending ? "Saving" : status === "saved" ? "Saved" : "Save wallet";
  const message =
    status === "saved" ? "Saved on this device. Prices across the site now use it." : status === "error" ? "That did not save. Try again." : status === "dirty" ? "Not saved yet." : "";

  return (
    <div className={s.layout}>
      <div className={s.choices}>
        {header}
        <label className={s.search}>
          <Search aria-hidden className="size-5 shrink-0" />
          <span className="sr-only">Search banks, cards and apps</span>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a bank, card or app" autoComplete="off" />
        </label>

        <label className={s.spend}>
          <input type="checkbox" checked={spend} onChange={(e) => { setSpend(e.target.checked); setStatus("dirty"); }} />
          <span>
            <b>I meet my cards&apos; minimum spend</b>
            Some cards give the movie offer only after you spend a set amount that month or quarter. Tick this if you usually do. Leave it off
            and we will not count those offers.
          </span>
        </label>

        {!sections.length && (
          <div className="rounded-lg bg-raised p-6">
            <p className="font-bold">Nothing called &ldquo;{query}&rdquo; has a movie offer we know of.</p>
            <p>Try the bank&apos;s name on its own.</p>
            <button type="button" onClick={() => setQuery("")} className={s.textButton}>
              Show everything
            </button>
          </div>
        )}

        {sections.map((section) => (
          <section key={section.kind} aria-labelledby={`h-${section.kind}`}>
            <h2 id={`h-${section.kind}`} className="type-title text-[2.25rem]">
              {section.title}
            </h2>
            <p className="mb-3 text-[0.9375rem] font-semibold">{section.hint}</p>
            <div className={s.sheet}>
              {section.groups.map((g) => (
                <fieldset key={g.name} className={s.group}>
                  <legend className={section.kind === "cards" ? s.bank : "sr-only"}>{g.name}</legend>
                  <div className={s.items}>
                    {g.items.map((i) => (
                      <label key={i.id} className={s.item}>
                        <input type="checkbox" className="sr-only" checked={picks[g.kind].includes(i.id)} onChange={() => toggle(g.kind, i.id)} />
                        <span>
                          <i aria-hidden>
                            <Check className="size-4" strokeWidth={3.5} />
                          </i>
                          <b>{i.label}</b>
                          {i.bestPerk && <small>{i.bestPerk}</small>}
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}
            </div>
          </section>
        ))}
      </div>

      <aside className={s.side} aria-label="Your wallet">
        <div className={s.pocketArea}>
          <ul className={s.stack} aria-label="In your wallet">
            <AnimatePresence initial={false}>
              {picked.map((p, i) => (
                <motion.li
                  key={p.key}
                  layout={!still}
                  initial={still ? false : { opacity: 0, y: -90, rotate: -8 }}
                  animate={{ opacity: 1, y: 0, rotate: ((i % 3) - 1) * 1.2 }}
                  exit={still ? { opacity: 0 } : { opacity: 0, x: 120, rotate: 12 }}
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  style={i === 1 ? RED : i % 2 ? PANEL : BONE}
                >
                  <span>{p.name}</span>
                  <button type="button" onClick={() => toggle(p.kind, p.id)} aria-label={`Take ${p.name} out`}>
                    <X aria-hidden className="size-4" />
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          <div className={s.pocket}>
            <p className="type-poster" aria-hidden>
              <span className={s.count}>{picked.length}</span>
            </p>
            <p className="type-title text-3xl">{picked.length ? "in your wallet" : "Your wallet is empty"}</p>
            <p className="sr-only" role="status">{picked.length} in your wallet</p>
          </div>
        </div>

        <p className="text-[0.9375rem] font-semibold">We only store product names, in a cookie on this device. Never card numbers.</p>

        <div className={s.desktopSave}>
          <button type="button" onClick={save} disabled={pending || !live} className={s.save}>
            {saveLabel}
          </button>
          <p role="status" className="font-bold">
            {message}
          </p>
          {status === "saved" && (
            <Link href="/" className={s.textButton}>
              See film prices with your wallet
            </Link>
          )}
        </div>
      </aside>

      <div className={s.bar}>
        <p className="min-w-0 leading-tight font-bold">
          {status === "saved" ? (
            <Link href="/" className="inline-flex min-h-11 items-center underline underline-offset-4">
              Saved. See film prices
            </Link>
          ) : (
            <>
              {picked.length} picked
              {message && <span className="block text-sm font-semibold">{message}</span>}
            </>
          )}
        </p>
        <span role="status" className="sr-only">
          {status === "saved" || status === "error" ? message : ""}
        </span>
        <button type="button" onClick={save} disabled={pending || !live} className={cn(s.save, "shrink-0")}>
          {saveLabel}
        </button>
      </div>
      <noscript>
        <p className="font-bold">Saving your wallet needs JavaScript switched on.</p>
      </noscript>
    </div>
  );
}
