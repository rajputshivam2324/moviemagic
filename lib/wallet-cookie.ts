// Cookie name and the one defensive parser for it, shared by reads and writes.
import { knownIds } from "./data/instruments";
import { DEFAULT_WALLETS } from "./engine/solver";
import { dayKeyIST } from "./format";
import type { Wallet } from "./data/view-types";

export const WALLET_COOKIE = "mm_wallet";
export const WALLET_COOKIE_OPTS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: 365 * 86_400,
};

export const monthIST = (ms = Date.now()): string => dayKeyIST(ms).slice(0, 7);

export function defaultWallet(): Wallet {
  return { cards: [], memberships: [], wallets: [...DEFAULT_WALLETS], spendGateMet: false, uses: { month: monthIST(), counts: {} } };
}

export const pick = (v: unknown, known: Set<string>): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && known.has(x)))] : [];

export async function parseWallet(raw: string | undefined): Promise<Wallet> {
  const fallback = defaultWallet();
  if (!raw) return fallback;
  try {
    const j = JSON.parse(raw) as Record<string, unknown> | null;
    if (!j || typeof j !== "object" || !Array.isArray(j.cards) || !Array.isArray(j.memberships) || !Array.isArray(j.wallets))
      return fallback;
    const known = await knownIds();
    const uses = j.uses as { month?: unknown; counts?: unknown } | undefined;
    const counts: Record<string, number> = {};
    if (uses && typeof uses.counts === "object" && uses.counts) {
      for (const [id, n] of Object.entries(uses.counts).slice(0, 50))
        if (Number.isInteger(n) && (n as number) > 0) counts[id] = Math.min(n as number, 99);
    }
    return {
      cards: pick(j.cards, known.cards),
      memberships: pick(j.memberships, known.memberships),
      wallets: pick(j.wallets, known.wallets),
      spendGateMet: j.spendGateMet === true,
      uses: typeof uses?.month === "string" && /^\d{4}-\d{2}$/.test(uses.month) ? { month: uses.month, counts } : fallback.uses,
    };
  } catch {
    return fallback;
  }
}
