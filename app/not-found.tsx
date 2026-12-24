import type { Metadata } from "next";
import Link from "next/link";
import "./not-found.css";

export const metadata: Metadata = { title: "Page not found · MovieMagic" };

export default function NotFound() {
  return (
    <main data-paper="black" className="nf">
      <div className="nf-ticket ticket">
        <div className="nf-main">
          <h1 className="type-poster nf-title">No such seat</h1>
          <p>That page is not here. The show may have ended, or the link has a typo.</p>
        </div>
        <Link href="/" className="perf nf-stub">
          Back to the films
        </Link>
      </div>
    </main>
  );
}
