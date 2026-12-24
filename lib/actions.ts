"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { existingOfferIds, insertPriceReport, showCinema } from "./data/writes";
import { mediumsFor } from "./data/mediums";
import type { MediumId } from "./data/flow-types";
import { knownIds } from "./data/instruments";
import { parseWallet, pick, monthIST, WALLET_COOKIE, WALLET_COOKIE_OPTS } from "./wallet-cookie";
import type { Wallet } from "./data/view-types";
import { getCityRow } from "./data/cities";
import { CITY_COOKIE } from "./city";

export async function saveWallet(
  input: Pick<Wallet, "cards" | "memberships" | "wallets" | "spendGateMet">,
): Promise<{ ok: true }> {
  const jar = await cookies();
  const current = await parseWallet(jar.get(WALLET_COOKIE)?.value);
  const known = await knownIds();
  const next: Wallet = {
    cards: pick(input?.cards, known.cards),
    memberships: pick(input?.memberships, known.memberships),
    wallets: pick(input?.wallets, known.wallets),
    spendGateMet: input?.spendGateMet === true,
    uses: current.uses,
  };
  jar.set(WALLET_COOKIE, JSON.stringify(next), WALLET_COOKIE_OPTS);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function setCity(slug: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(await getCityRow(slug))) return { ok: false, error: "We do not cover that city." };
  (await cookies()).set(CITY_COOKIE, slug, WALLET_COOKIE_OPTS);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function reportPrice(input: {
  showId: string;
  total: number;
  seats: number;
  offerIds: string[];
  medium?: MediumId; // where they booked
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { showId, total, seats, offerIds } = input ?? {};
  if (!Number.isInteger(total) || total < 0 || total > 50_000)
    return { ok: false, error: "Enter the total as a whole number of rupees, up to ₹50,000." };
  if (!Number.isInteger(seats) || seats < 1 || seats > 8) return { ok: false, error: "Seats must be between 1 and 8." };
  const cinema = typeof showId === "string" ? await showCinema(showId) : null;
  if (!cinema) return { ok: false, error: "We could not find that show." };
  // only a place that sells this cinema; District if they did not say
  const channel = mediumsFor(cinema).find((m) => m.id === input.medium)?.id ?? "DISTRICT";

  await insertPriceReport({ showId, channel, total, seats });

  // count one use of each offer they say they used, so monthly caps apply next time
  const ids = Array.isArray(offerIds) ? [...new Set(offerIds.filter((x) => typeof x === "string"))].slice(0, 6) : [];
  const real = await existingOfferIds(ids);
  if (real.length) {
    const jar = await cookies();
    const w = await parseWallet(jar.get(WALLET_COOKIE)?.value);
    const month = monthIST();
    const counts = w.uses.month === month ? { ...w.uses.counts } : {};
    for (const id of real) counts[id] = (counts[id] ?? 0) + 1;
    jar.set(WALLET_COOKIE, JSON.stringify({ ...w, uses: { month, counts } }), WALLET_COOKIE_OPTS);
    revalidatePath("/", "layout");
  }
  return { ok: true };
}
