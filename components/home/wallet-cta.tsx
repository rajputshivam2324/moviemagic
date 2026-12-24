import Link from "next/link";
import "./sections.css";

export function WalletCta({ offers }: { offers: number }) {
  return (
    <section data-paper="bone" className="cta wrap" aria-labelledby="cta-title">
      <h2 id="cta-title" className="type-poster cta-title">
        <span className="cta-line">
          <span>Your price </span>
          <span>depends </span>
        </span>
        <span className="cta-line cta-line-2">
          <span>on the cards </span>
          <span>you hold.</span>
        </span>
      </h2>
      <div className="cta-foot">
        <p>
          {offers > 0
            ? `We compare ${offers.toLocaleString("en-IN")} offers from banks, wallets and memberships. Tick the ones you have and every price on this site changes to yours.`
            : "Tick the bank cards, wallets and memberships you have, and every price on this site changes to yours."}
          <br />
          We never ask for card numbers.
        </p>
        <Link href="/wallet" className="stub-button">
          Add my cards
        </Link>
      </div>
    </section>
  );
}
