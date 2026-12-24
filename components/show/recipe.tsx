// How to get the price on the ticket: a gift card if there is one, the booking
// site's front page, what to search for there, the code, and the total.
import { ArrowUpRight } from "lucide-react";
import { inr } from "@/lib/format";
import { CopyCode } from "@/components/offers/copy-code";
import type { FlowStack } from "@/lib/data/flow-types";
import { giftCards, restOf, tidy, type Breakdown } from "./breakdown";
import s from "./show.module.css";

const MODE: Record<string, string> = { UPI: "UPI", CARD: "card", NETBANKING: "net banking" };
export const paidBy = (modes: string[]) => {
  const xs = modes.map((m) => MODE[m] ?? m);
  return xs.length > 1 ? `${xs.slice(0, -1).join(", ")} or ${xs.at(-1)}` : (xs[0] ?? "");
};
export const isGiftWarning = (w: string, vendor: string) =>
  w.toLowerCase().includes(vendor.toLowerCase()) || /gift card|voucher|balance|leftover|left to pay/i.test(w);

/** Caveats about the figures themselves; the ticket shows these. */
export const isEstimate = (w: string) => /^(We have not confirmed|The seat price was seen|The booking fee on)/.test(w);

function Notes({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <ul className={s.notes}>
      {[...new Set(items.map(tidy))].map((n) => (
        <li key={n}>{n}</li>
      ))}
    </ul>
  );
}

/** The step the red button is on. "pay" is the return to the booking site with the card. */
export type PayStep = "gift" | "site" | "pay";

function Now() {
  return <span className={s.now}>Do this now</span>;
}

export function Recipe({
  stack,
  b,
  place,
  href,
  search,
  checkFirst,
  atCounter,
  seatsTotal,
  active,
  onGift,
  onGo,
}: {
  stack: FlowStack;
  b: Breakdown;
  /** "PVR" */
  place: string;
  href: string;
  /** what to look for on the site */
  search: string;
  /** the total is our estimate, so see it on the site before buying a card for it */
  checkFirst: boolean;
  /** bought in person: nothing to search for online */
  atCounter: boolean;
  /** the seats alone, without booking fee or tax */
  seatsTotal: number;
  active: PayStep;
  onGift: () => void;
  onGo: () => void;
}) {
  const gc = stack.gc;
  const coded = stack.offers.filter((o) => o.code);
  const uncoded = stack.offers.filter((o) => !o.code);
  const warnings = stack.warnings.filter((w) => !isEstimate(w));
  // the gift card's own conditions are explained with the routes above
  const rest = gc ? warnings.filter((w) => !isGiftWarning(w, gc.vendor)) : warnings;

  const payLine = () => {
    const withWhat = stack.payWith ? ` with ${stack.payWith}` : "";
    const back = checkFirst ? `Go back to ${place}. ` : "";
    if (gc && atCounter)
      return `Pay with the gift card at the counter${stack.payAtCheckout > 0 ? `, and the other ${inr(stack.payAtCheckout)} by card, UPI or cash` : ""}.`;
    if (gc && stack.payAtCheckout <= 0) return `${back}Pay with the gift card. Nothing more to pay.`;
    if (gc) return `${back}Enter the gift card for your seats, then pay ${restOf(stack.payAtCheckout, seatsTotal - gc.face)}${withWhat || " by card or UPI"}.`;
    return `Pay ${inr(stack.payAtCheckout)}${withWhat || " any way you like"}.`;
  };

  const giftStep = gc && (
    <li key="gift" aria-current={active === "gift" ? "step" : undefined}>
      {active === "gift" && <Now />}
      {active !== "gift" && active === (checkFirst ? "pay" : "site") && <span className={s.opened}>You opened {gc.vendor}</span>}
      <h3>
        Buy {giftCards(gc)} on {gc.vendor}
      </h3>
      <p>
        It costs {inr(gc.cost)}. {checkFirst ? `Only once ${place} shows the total you expect.` : `Do this before you open ${place}.`}
      </p>
      {gc.url && (
        <a href={gc.url} target="_blank" rel="noopener" onClick={onGift} className={s.link}>
          Open {gc.vendor}
          <ArrowUpRight aria-hidden className="size-4" />
        </a>
      )}
    </li>
  );
  const siteStep = atCounter ? (
    <li key="site" aria-current={active === "site" ? "step" : undefined}>
      {active === "site" && <Now />}
      <h3>Go to the PVR counter at the cinema</h3>
      <p>Ask for the total before you pay. Seats can sell out before you arrive.</p>
    </li>
  ) : (
    <li key="site" aria-current={active === "site" ? "step" : undefined}>
      {active === "site" && <Now />}
      <h3>
        Go to {place} and {checkFirst ? "start this booking" : "find this show"}
      </h3>
      <p>We open {place}&apos;s front page. Search there for:</p>
      <CopyCode code={search} plain />
      {checkFirst && (
        <p>
          <b>Do not pay yet.</b> We expect {inr(seatsTotal)} for the seats, {inr(b.counter + b.fee)} in all. If the seat price is different, change the card amount to match
          before you buy it.
        </p>
      )}
      <a href={href} target="_blank" rel="noopener" onClick={onGo} className={s.link}>
        Go to {place}
        <ArrowUpRight aria-hidden className="size-4" />
      </a>
    </li>
  );

  return (
    <ol className={s.steps}>
      {checkFirst ? [siteStep, giftStep] : [giftStep, siteStep]}
      {coded.map((o) => (
        <li key={o.name}>
          <h3>Apply the code</h3>
          <p>{tidy(o.name)}</p>
          <CopyCode code={o.code!} />
        </li>
      ))}
      <li aria-current={active === "pay" ? "step" : undefined}>
        {active === "pay" && <Now />}
        <h3>{payLine()}</h3>
        {uncoded.length > 0 && <p>This applies the offer: {uncoded.map((o) => tidy(o.name)).join(" and ")}.</p>}
        <Notes items={[...stack.tips, ...rest]} />
        {stack.offers.map((o) =>
          o.tncUrl || o.url ? (
            <a key={o.name} href={(o.tncUrl ?? o.url)!} target="_blank" rel="noopener" className={s.terms}>
              Offer terms: {tidy(o.name)}
            </a>
          ) : null,
        )}
      </li>
      <li>
        <h3>Expect to pay {inr(b.payToday)} in all</h3>
        <p>
          {b.cashback > 0
            ? `${inr(b.cashback)} comes back to you later, so the seats cost ${inr(b.final)}.`
            : gc
              ? "That is the gift card plus anything paid on the booking site."
              : "If the site shows a higher total, check the offer was applied before you pay."}
        </p>
      </li>
    </ol>
  );
}
