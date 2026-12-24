// Server only: the visitor's wallet lives in one httpOnly cookie. No accounts.
import { cookies } from "next/headers";
import { parseWallet, monthIST, WALLET_COOKIE } from "./wallet-cookie";
import type { Profile } from "./engine/solver";
import type { Wallet } from "./data/view-types";

export async function readWallet(): Promise<Wallet> {
  return parseWallet((await cookies()).get(WALLET_COOKIE)?.value);
}

export function toProfile(w: Wallet): Profile {
  return {
    cards: w.cards,
    memberships: w.memberships,
    wallets: w.wallets,
    spendGateMet: w.spendGateMet,
    usesThisMonth: w.uses.month === monthIST() ? w.uses.counts : {},
  };
}
