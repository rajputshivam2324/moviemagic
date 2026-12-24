import Link from "next/link";
import { Split } from "@/components/motion/split";
import { FooterNote } from "@/components/home/footer-note";
import { cityOption } from "@/lib/data/cities";
import { readCity } from "@/lib/city";
import "./footer.css";

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/offers", label: "Offers" },
  { href: "/wallet", label: "My cards" },
];

export async function Footer() {
  const { slug, name: cityName } = await cityOption(await readCity());

  return (
    <footer data-paper="black" className="site-footer wrap">
      <p className="site-footer-mark" aria-hidden>
        <Split text="MovieMagic" bare className="kl-hover type-poster [--wdth-hover:96] [--wdth:112]" />
      </p>
      <div className="site-footer-row">
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="flex min-h-11 items-center text-xl font-bold hover:underline">
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="space-y-1">
          <FooterNote slug={slug} cityName={cityName} />
          <p>We never take payment. You book on the official site.</p>
        </div>
      </div>
    </footer>
  );
}
