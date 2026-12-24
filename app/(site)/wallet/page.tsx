// Which cards, apps and memberships the visitor holds. No account needed.
import type { Metadata } from "next";
import { getInstruments } from "@/lib/data/site";
import { readWallet } from "@/lib/wallet";
import { WalletPicker } from "@/components/wallet/wallet-picker";

export const dynamic = "force-dynamic"; // reads the database

export const metadata: Metadata = {
  title: "Your wallet",
  description: "Tick the bank cards, payment apps and memberships you hold, and see movie ticket prices worked out for them.",
};

export default async function WalletPage() {
  const [groups, wallet] = await Promise.all([getInstruments(), readWallet()]);
  return (
    <div data-paper="black" className="min-h-screen pt-4 pb-16">
      <div className="wrap">
        <WalletPicker
          groups={groups}
          header={
            <header key="header" className="grid gap-2">
              <h1 className="type-title text-[clamp(2.5rem,5vw,4.5rem)]">What&apos;s in your wallet</h1>
              <p className="max-w-xl leading-snug font-semibold">
                Pick your cards once and every price on the site counts the offers you can actually use.
              </p>
            </header>
          }
          initial={{ cards: wallet.cards, memberships: wallet.memberships, wallets: wallet.wallets, spendGateMet: wallet.spendGateMet }}
        />
      </div>
    </div>
  );
}
