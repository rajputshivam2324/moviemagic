"use client";

// One show, as a guide: pick seats on the live map, see the plain ways to book
// them, what each place charges and which discounts work, then how to do it.
// Nothing here reserves or sells a seat.
import { useCallback, useDeferredValue, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ArrowUpRight, Minus, Plus, RotateCw } from "lucide-react";
import NumberFlow, { type Format } from "@number-flow/react";
import { inr } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CopyCode } from "@/components/offers/copy-code";
import { MAX_QTY, type FlowPayload, type MediumId, type OfferLine } from "@/lib/data/flow-types";
import { headlineOn, priceOn, type Line } from "@/lib/engine/market";
import { breakdown, doubt, holder, seatName, tidy } from "./breakdown";
import { Discounts } from "./discounts";
import { Mediums } from "./mediums";
import { PriceTicket } from "./price-ticket";
import { Recipe, isEstimate, type PayStep } from "./recipe";
import { ReportPrice } from "./report-price";
import { GiftTrick, RouteList } from "./route-list";
import { maybeBetter, plainRoutes, type Route } from "./routes";
import { SeatMap } from "./seat-map";
import { bestSeats, linesOf, readHall, seatsOf, type Hall } from "./seats";
import { useSeats, type Seats } from "./use-seats";
import s from "./show.module.css";
import m from "./seat-map.module.css";

const INR: Format = { style: "currency", currency: "INR", maximumFractionDigits: 0 };
const subscribe = () => () => {};
const storeKey = (showId: string) => `mm_seats:${showId}`;

interface Picks {
  hall: Hall | null;
  ids: string[];
  said: string;
  /** bumped when the map should scroll to the picks */
  centre: number;
}

const plural = (n: number, word = "seat") => `${n} ${word}${n === 1 ? "" : "s"}`;
const namesOf = (hall: Hall, ids: string[]) => seatsOf(hall, ids).map((x) => x.name).join(", ");

function pickBest(picks: Picks, hall: Hall, n: number, area?: string): Picks {
  const { ids, together } = bestSeats(hall, n, area);
  const said = !ids.length
    ? "No free seats are left for this show."
    : ids.length < n
      ? `Only ${plural(ids.length)} free.`
      : !together
        ? `There are no ${n} free seats side by side, so these are the best ${n} apart.`
        : "";
  return { hall, ids, said, centre: picks.centre + 1 };
}

/** The first map picks seats; a later one drops any that have since gone. */
function onNewMap(picks: Picks, hall: Hall, showId: string, qty: number, area?: string): Picks {
  if (!picks.hall) {
    let saved: unknown = null;
    try {
      saved = JSON.parse(sessionStorage.getItem(storeKey(showId)) ?? "null");
    } catch {
      // storage can be blocked; then nothing was saved
    }
    const ids = Array.isArray(saved) ? saved.filter((id): id is string => hall.byId.get(id)?.free === true).slice(0, MAX_QTY) : [];
    return ids.length ? { hall, ids, said: "", centre: picks.centre + 1 } : pickBest(picks, hall, qty, area);
  }
  const gone = picks.ids.filter((id) => !hall.byId.get(id)?.free);
  const said = gone.length
    ? `${namesOf(picks.hall, gone)} ${gone.length === 1 ? "was" : "were"} just taken, so we removed ${gone.length === 1 ? "it" : "them"}.`
    : "";
  return { hall, ids: picks.ids.filter((id) => !gone.includes(id)), said, centre: picks.centre };
}

function Ago({ at, words = false }: { at: number; words?: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(id);
  }, [at]);
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  const minutes = Math.round(seconds / 60);
  if (words) return <>{minutes < 1 ? "just now" : `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`}</>;
  return <>{seconds < 90 ? `${seconds} s` : `${minutes} min`} ago</>;
}

const WHY: Record<Extract<Seats, { status: "unavailable" }>["reason"], string> = {
  "not-offered": "We cannot read a seat map for this cinema, so choose a class and a number of seats.",
  busy: "We could not load the seat map just now, so choose a class and a number of seats.",
  "free-seating": "Seats here are not numbered, so choose a class and a number of seats.",
  "no-copy": "We have no recent seat map for this show, so choose a class and a number of seats. The booking site shows which are free.",
  started: "This show has started, so there is no seat map.",
};

export function ShowBoard({
  payload,
  showId,
  initialQty,
  budget,
  film,
  cinema,
  when,
  header,
}: {
  payload: FlowPayload;
  showId: string;
  initialQty: number;
  /** the visitor's limit for these tickets, from the film page */
  budget: number | null;
  film: string;
  cinema: string;
  /** "Thu, 24 Dec, 11:00 PM" */
  when: string;
  header: React.ReactNode;
}) {
  const { seats, checking, failed, refresh } = useSeats(showId);
  const map = seats.status === "ok" ? seats.map : null;
  const hall = useMemo(() => (map ? readHall(map) : null), [map]);
  const areas = useMemo(() => map?.areas.map((a) => ({ ...a, name: seatName(a.name) })), [map]);
  const live = useSyncExternalStore(subscribe, () => true, () => false);

  const [picks, setPicks] = useState<Picks>({ hall: null, ids: [], said: "", centre: 0 });
  // someone on a budget came from a price for the cheapest class, so start there
  const startIn = budget === null ? undefined : map?.areas.filter((a) => a.free >= initialQty).sort((a, x) => a.price - x.price)[0]?.name;
  if (hall && picks.hall !== hall) setPicks(onNewMap(picks, hall, showId, initialQty, startIn));
  // kept for the visit, so a trip to the wallet and back does not lose them
  useEffect(() => {
    if (!picks.hall) return;
    try {
      sessionStorage.setItem(storeKey(showId), JSON.stringify(picks.ids));
    } catch {
      // not being able to remember is harmless
    }
  }, [picks, showId]);

  // without a map: a class and a count. Also what is priced while the map loads.
  const [klass, setKlass] = useState(payload.classes[0]?.name ?? "");
  const [count, setCount] = useState(initialQty);

  const toggle = useCallback((id: string) => {
    setPicks((p) => {
      const seat = p.hall?.byId.get(id);
      if (!p.hall || !seat) return p;
      if (!seat.free) return { ...p, said: `${seat.name} is taken.` };
      if (p.ids.includes(id)) return { ...p, ids: p.ids.filter((x) => x !== id), said: "" };
      if (p.ids.length >= MAX_QTY) return { ...p, said: `You can pick up to ${MAX_QTY} seats.` };
      return { ...p, ids: [...p.ids, id], said: "" };
    });
  }, []);

  const picked = hall && picks.hall === hall ? seatsOf(hall, picks.ids) : [];
  const chosenClass = payload.classes.find((c) => c.name === klass) ?? payload.classes[0];
  const lines: Line[] = map ? linesOf(picked) : chosenClass ? [{ name: chosenClass.name, base: chosenClass.base, qty: count }] : [];
  const qty = lines.reduce((n, l) => n + l.qty, 0);

  // pricing every discount takes a moment: paint the tapped seat first
  const key = useDeferredValue(JSON.stringify(lines));
  const priced = useMemo(() => {
    const chosen = JSON.parse(key) as Line[];
    if (!chosen.length) return null;
    const quotes = payload.mediums.map((medium) => ({ medium, ...priceOn(payload, medium.id, chosen) }));
    const routes = plainRoutes(payload, chosen, quotes);
    return { quotes, routes, maybe: maybeBetter(routes, quotes), seatsTotal: chosen.reduce((t, l) => t + l.qty * l.base, 0) };
  }, [key, payload]);

  const [wanted, setWanted] = useState<MediumId | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  /** how far along the pay steps the visitor is, and for which route */
  const [done, setDone] = useState({ key: "", n: 0 });
  const [went, setWent] = useState(false);

  // the cheapest place we know sells this cinema, as the film page counts it
  const quotes = priced?.quotes;
  const cheapest = quotes?.filter((x) => x.medium.confirmed).sort((a, x) => a.best.effectiveLater - x.best.effectiveLater)[0];
  const current = quotes?.find((x) => x.medium.id === wanted) ?? cheapest ?? quotes?.[0];
  const route = priced?.routes.find((r) => r.pick === pick && r.medium.id === current?.medium.id);
  const chosen = current?.offers.find((o) => o.id === pick && o.works);
  const stack = route?.stack ?? chosen?.stack ?? current?.best;
  const b = current && stack ? breakdown(current.counter, stack) : null;
  const medium = current?.medium ?? payload.mediums[0];
  const place = medium?.label ?? "the booking site";
  const href = `/go/${showId}?on=${medium?.id ?? "DISTRICT"}`;
  const estimated = !!medium && (medium.priceIsEstimate || medium.feeIsEstimate);

  const names = picked.map((x) => x.name).join(", ");
  const seatText = map ? `${plural(qty)}: ${names}` : `${qty} ${chosenClass ? seatName(chosenClass.name) : ""} ${qty === 1 ? "seat" : "seats"}`;
  const classNames = [...new Set(lines.map((l) => seatName(l.name)))].join(" and ");
  const search = `${film}, ${cinema}, ${when}, ${map ? `seats ${names}` : seatText}`;

  const gc = stack?.gc ?? null;
  const signature = `${medium?.id}|${stack?.offerIds.join()}|${gc?.vendor ?? ""}`;
  const giftKey = `${signature}|${gc?.cost ?? 0}`;
  // a voucher bought for the wrong amount is money lost: with our own estimate, see the total first
  const checkFirst = !!gc && estimated && !medium.counter;
  const order: PayStep[] = !gc ? ["site"] : checkFirst ? ["site", "gift", "pay"] : ["gift", "site"];
  const progress = done.key === giftKey ? Math.min(done.n, order.length - 1) : 0;
  const step = order[progress];
  const codes = b && step !== "gift" ? (stack?.offers.flatMap((o) => (o.code ? [o.code] : [])) ?? []) : [];
  // wait a tick, so the click still follows the link before the button becomes the next one
  const advance = (from: PayStep) => setTimeout(() => step === from && setDone({ key: giftKey, n: progress + 1 }));
  const go = () => {
    setWent(true);
    advance("site");
  };
  const onGift = () => advance("gift");

  // a price that rests on a card not held, or on an offer we cannot vouch for
  const preview = chosen
    ? [chosen.access === "needs" ? `you need ${holder(chosen.who)} for this price` : null, doubt(chosen, place)].filter(Boolean).join(". ")
    : "";
  const onTicket = (o: OfferLine) =>
    chosen && !route ? o.id === chosen.id : !!stack && (stack.offerIds.includes(o.id) || (!!stack.gc && o.name === `${stack.gc.vendor} ${stack.gc.brand} gift card`));
  const takeRoute = (r: Route) => {
    setWanted(r.medium.id);
    setPick(r.pick);
  };

  // the trick is taught once: with the ticket's card, else the no-card route's
  const trick =
    stack?.gc && current
      ? { stack, counter: current.counter, place, checkFirst: estimated && !medium.counter, seatsTotal: priced!.seatsTotal }
      : priced?.routes.flatMap((r) => {
          const quote = priced.quotes.find((q) => q.medium.id === r.medium.id);
          const checkFirst = r.medium.priceIsEstimate || r.medium.feeIsEstimate;
          return r.kind === "nocard" && r.stack.gc && quote ? [{ stack: r.stack, counter: quote.counter, place: r.medium.label, checkFirst, seatsTotal: priced.seatsTotal }] : [];
        })[0];

  // the cheapest class of this hall with room, honestly priced; the film page quotes it
  const over = b && budget !== null ? b.payToday - budget : 0;
  const cheapestClass = useMemo(() => {
    const classes = areas
      ? areas.filter((a) => a.free >= qty).map((a) => ({ name: a.name, base: a.price }))
      : payload.classes.map((c) => ({ name: seatName(c.name), base: c.base }));
    const c = classes.sort((a, x) => a.base - x.base)[0];
    return c && qty ? { name: seatName(c.name), total: headlineOn(payload, [{ ...c, qty }]).stack.outNow } : null;
  }, [areas, payload, qty]);
  const inCheapest = !!cheapestClass && lines.every((l) => seatName(l.name) === cheapestClass.name);
  const cheaper = cheapestClass && b && !inCheapest && cheapestClass.total < b.payToday ? cheapestClass : null;
  const fits = cheaper && budget !== null && cheaper.total <= budget ? cheaper : null;
  const useCheaper = () => {
    if (!cheaper) return;
    setPick(null);
    setWanted(null);
    if (hall && map) {
      const area = map.areas.find((a) => seatName(a.name) === cheaper.name)?.name;
      setPicks((p) => pickBest(p, hall, qty, area));
    } else setKlass(payload.classes.find((c) => seatName(c.name) === cheaper.name)?.name ?? klass);
  };
  const budgetLine = b && budget !== null && (
    <div className={s.budget}>
      <p>
        {over > 0 ? `${inr(over)} over your ${inr(budget)} budget.` : `${inr(-over)} left of your ${inr(budget)} budget.`}
        {estimated ? " This price is an estimate." : ""}
      </p>
      {over > 0 &&
        (fits ? (
          <button type="button" onClick={useCheaper}>
            Use {fits.name} instead: {inr(fits.total)}
          </button>
        ) : (
          <p>No class in this hall fits it for {plural(qty)}.</p>
        ))}
    </div>
  );

  // the red button is always the first unfinished step
  const primary = (className: string, arrow: boolean) => {
    if (step === "gift" && !gc!.url)
      // a seller with no link cannot be opened, only confirmed
      return (
        <button type="button" onClick={onGift} className={className}>
          I have the gift card
        </button>
      );
    return (
      <a href={step === "gift" ? gc!.url! : href} target="_blank" rel="noopener" onClick={step === "gift" ? onGift : go} className={className}>
        {step === "gift" ? `Buy the ${inr(gc!.face)} gift card` : step === "pay" ? `Pay on ${place}` : medium.counter ? "Open PVR's site" : `${progress > 0 ? "Now go" : "Go"} to ${place}`}
        {step === "gift" && <span className="sr-only"> on {gc!.vendor}</span>}
        {arrow && <ArrowUpRight aria-hidden className="size-5 shrink-0" />}
      </a>
    );
  };
  const skip = step === "gift" && !checkFirst && (
    <a href={href} target="_blank" rel="noopener" onClick={go} className={s.skip}>
      Skip, go to {place}
    </a>
  );
  const codeRow = codes.length > 0 && (
    <div className={s.codes}>
      <span>
        {codes.length === 1 ? "Code" : "Codes"} for {place}
      </span>
      {codes.map((code) => (
        <CopyCode key={code} code={code} />
      ))}
    </div>
  );

  const stepper = (value: number, set: (n: number) => void, disabled: boolean) => (
    <div className={m.count} role="group" aria-label="Number of seats">
      <button type="button" onClick={() => set(value - 1)} disabled={disabled || value <= 1} aria-label="One seat fewer">
        <Minus aria-hidden className="size-4" />
      </button>
      <span aria-live="polite">{plural(value)}</span>
      <button type="button" onClick={() => set(value + 1)} disabled={disabled || value >= MAX_QTY} aria-label="One seat more">
        <Plus aria-hidden className="size-4" />
      </button>
    </div>
  );
  const best = (n: number) => hall && setPicks((p) => pickBest(p, hall, n));
  const size = picked.length || initialQty;

  return (
    <div className={s.board}>
      <div className={s.head}>{header}</div>

      <section aria-labelledby="seats-title" className={s.seatsArea}>
        {seats.status === "unavailable" ? (
          <div className={s.fallback}>
            <h2 id="seats-title" className="type-title text-[2.25rem]">
              Your seats
            </h2>
            <p className="font-semibold">{WHY[seats.reason]}</p>
            {seats.reason === "busy" && (
              <button type="button" onClick={refresh} disabled={checking} className={cn(m.act, "justify-self-start")}>
                <RotateCw aria-hidden className={cn("size-4", checking && m.spin)} />
                Try the seat map again
              </button>
            )}
            {payload.classes.length ? (
              <>
                <fieldset>
                  <legend className="font-bold">Seat class</legend>
                  <div className={s.classes}>
                    {payload.classes.map((c) => (
                      <label key={c.name}>
                        <input type="radio" name="klass" className="sr-only" checked={c.name === chosenClass?.name} onChange={() => setKlass(c.name)} />
                        <span>
                          {seatName(c.name)}
                          <b>{inr(c.base)}</b>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                {stepper(count, setCount, false)}
              </>
            ) : (
              <p>We have no seat prices for this show yet. The booking site will have them.</p>
            )}
          </div>
        ) : (
          <>
            <h2 id="seats-title" className="type-title text-[2.25rem]">
              Pick your seats
            </h2>
            <p className={m.note}>This does not hold them. You book on the site you choose.</p>
            <div className={m.tools}>
              {stepper(size, best, !hall)}
              <button type="button" onClick={() => best(size)} disabled={!hall} className={m.act}>
                Best {size === 1 ? "seat" : `${size} together`}
              </button>
              <p className={m.checked}>
                {map && seats.status === "ok" && seats.saved ? (
                  <span>
                    Seats as of <Ago at={map.checkedAt} words />. Check again on the booking site before you pay.
                  </span>
                ) : map ? (
                  <>
                    <span>
                      Seats checked <Ago at={map.checkedAt} />
                    </span>
                    <button type="button" onClick={refresh} disabled={checking}>
                      <RotateCw aria-hidden className={cn("size-4", checking && m.spin)} />
                      {checking ? "Checking" : "Refresh"}
                    </button>
                  </>
                ) : (
                  <span>Reading the seat map</span>
                )}
              </p>
            </div>
            {hall && areas ? (
              <SeatMap areas={areas} hall={hall} picked={picks.ids} centre={picks.centre} onToggle={toggle} />
            ) : (
              <div className={m.frame} role="status" aria-label="Loading the seat map">
                <div className={m.blank} aria-hidden>
                  {[62, 74, 86, 86, 92, 92, 100, 100].map((w, i) => (
                    <i key={i} style={{ width: `${w}%` }} />
                  ))}
                  <noscript>
                    <p>The seat map needs JavaScript. The price shown is for the cheapest class.</p>
                  </noscript>
                </div>
              </div>
            )}
            <ul className={m.legend} aria-label="Legend">
              <li>
                <i aria-hidden /> Free
              </li>
              <li>
                <i aria-hidden className={m.picked} /> Picked
              </li>
              <li>
                <i aria-hidden className={m.taken}>
                  &times;
                </i>{" "}
                Taken
              </li>
            </ul>
            <p className={m.said} role="status">
              {[picks.said, failed ? "We could not check the seats again; this is the earlier map." : "", map && picked.length ? `Picked ${names}.` : ""]
                .filter(Boolean)
                .join(" ")}
            </p>
          </>
        )}
      </section>

      <div className={s.chooseArea}>
        {priced && current && cheapest && stack ? (
          <>
            <RouteList
              routes={priced.routes}
              hasCards={payload.profile.cards.length + payload.profile.memberships.length > 0}
              maybe={priced.maybe}
              onMaybe={() => {
                setWanted(priced.maybe!.medium.id);
                setPick(priced.maybe!.offer.id);
              }}
              onTicket={stack}
              place={place}
              onPick={takeRoute}
            />
            {trick && <GiftTrick {...trick} />}
            <Mediums
              quotes={priced.quotes}
              cheapest={cheapest.medium.id}
              selected={current.medium.id}
              onSelect={(id) => {
                setWanted(id);
                setPick(null);
              }}
            />
            <Discounts
              offers={current.offers}
              place={place}
              onTicket={onTicket}
              onChoose={(id) => {
                setWanted(current.medium.id);
                setPick(id);
              }}
            />
          </>
        ) : (
          map && <p className="text-lg font-bold">Pick a seat to see what it costs and how to pay less.</p>
        )}
      </div>

      <div className={s.ticketArea}>
        <article data-paper="bone" className={s.ticket} aria-label="Your price">
          <div className={s.ticketHead}>
            <p className={s.ticketPlace}>{b ? `On ${place}` : "Your ticket"}</p>
            <p>{b ? (map ? `${names} in ${classNames}` : seatText) : "No seats picked"}</p>
            {b && seats.status === "loading" && <p className={s.fine}>For the cheapest class, until you pick seats.</p>}
            {preview && (
              <p className={s.preview}>
                Preview: {preview}.
                <button
                  type="button"
                  onClick={() => {
                    setPick(null);
                    setWanted(null);
                  }}
                >
                  Back to my best price
                </button>
              </p>
            )}
          </div>
          <div className={s.cut} />
          {b && stack ? (
            <>
              <PriceTicket
                key="sum"
                choice={signature}
                b={b}
                stack={stack}
                seats={plural(qty)}
                estimatedFee={medium.feeIsEstimate}
                estimated={estimated}
              />
              <div className={s.foot}>
                {budgetLine}
                {cheaper && over <= 0 && (
                  <button type="button" onClick={useCheaper} className={s.skip}>
                    {cheaper.name} seats cost less: {inr(cheaper.total)}
                  </button>
                )}
                {codeRow}
                {primary(cn(s.button, s.main, s.wide), true)}
                {skip}
                {checkFirst && step === "site" && b && (
                  <p className={s.fine}>
                    <b>Do not pay yet.</b> Check the seats cost {inr(priced!.seatsTotal)}, {inr(b.counter + b.fee)} in all, then buy the gift card.
                  </p>
                )}
                <p className={s.fine}>
                  We open the front page of {step === "gift" ? gc!.vendor : medium.counter ? "PVR" : place}. We never take money or hold seats.
                </p>
                {[...new Set([...stack.warnings.filter(isEstimate), ...(medium.note ? [medium.note] : [])])].map((w) => (
                  <p key={w} className={s.fine}>
                    {tidy(w)}
                  </p>
                ))}
                <p className="sr-only" role="status">
                  {progress > 0 ? (step === "gift" ? `Next, buy the gift card on ${gc!.vendor}.` : `Next, go to ${place}.`) : ""}
                </p>
              </div>
            </>
          ) : (
            <p className={s.pickFirst}>Tap free seats on the map and the price appears here.</p>
          )}
        </article>
      </div>

      <div className={s.howArea}>
        {b && stack && (
          <>
            <section aria-labelledby="how-title">
              <h2 id="how-title" className="type-title mb-4 text-[2.25rem]">
                How to get this price
              </h2>
              <Recipe
                stack={stack}
                b={b}
                place={place}
                href={href}
                search={search}
                checkFirst={checkFirst}
                atCounter={!!medium.counter}
                seatsTotal={priced?.seatsTotal ?? 0}
                active={step}
                onGift={onGift}
                onGo={go}
              />
            </section>
            {live && (
              <details className={s.receipt} open={went || undefined}>
                <summary>{went ? "Tell us what you paid" : "Already booked? Tell us what you paid"}</summary>
                <ReportPrice key={`${key}|${signature}`} showId={showId} seats={qty} offerIds={stack.offerIds} expected={b.payToday} medium={medium.id} />
              </details>
            )}
          </>
        )}
      </div>

      <div className={s.bar}>
        {b ? (
          <>
            {codeRow}
            <div className={s.barRow}>
              <p>
                <span className={cn("type-price", s.barPrice)}>{live ? <NumberFlow value={b.payToday} format={INR} locales="en-IN" /> : inr(b.payToday)}</span>
                <span>
                  {preview
                    ? "preview price"
                    : budget !== null
                    ? over > 0
                      ? `${inr(over)} over budget`
                      : "within budget"
                    : `${plural(qty)} on ${place}`}
                  {b.cashback > 0 ? `, ${inr(b.cashback)} back later` : ""}
                </span>
              </p>
              {primary(cn(s.button, s.main), false)}
            </div>
            {skip}
          </>
        ) : (
          <div className={s.barRow}>
            <p>No seats picked</p>
            {hall && (
              <button type="button" onClick={() => best(initialQty)} className={s.button}>
                Pick the best {initialQty === 1 ? "seat" : initialQty}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
