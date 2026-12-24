import Link from "next/link";
import { Menu } from "lucide-react";
import { AuthButton } from "./auth";
import { MovieSearch } from "./movie-search";
import { CityPicker } from "@/components/home/city-picker";
import { MobileMenu } from "@/components/home/mobile-menu";
import { Split } from "@/components/motion/split";
import { cityOption } from "@/lib/data/cities";
import { readCity } from "@/lib/city";
import "./header.css";

export const NAV = [
  { href: "/#films", label: "Films" },
  { href: "/offers", label: "Offers" },
  { href: "/wallet", label: "My cards" },
];

export async function Header() {
  const city = await cityOption(await readCity());

  return (
    <header data-site-header className="wrap relative z-30 flex h-(--nav-h) items-center gap-1 bg-paper sm:gap-3">
      <Link href="/" aria-label="MovieMagic home" className="flex h-11 shrink-0 items-center">
        <Split
          text="MovieMagic"
          className="kl-hover text-[1.45rem] tracking-[-0.03em] [--wdth-hover:112] [--wdth:82] sm:text-[1.9rem]"
        />
      </Link>
      <div className="flex min-w-0 items-center gap-2">
        <CityPicker current={city} />
      </div>
      <nav aria-label="Main" className="mr-1 ml-auto hidden items-center gap-1 md:flex">
        {NAV.map((n) => (
          <Link
            key={n.href}
            href={n.href}
            className="flex h-11 items-center rounded-md px-3 font-semibold underline-offset-[6px] hover:underline hover:decoration-[3px] hover:decoration-dotted"
          >
            {n.label}
          </Link>
        ))}
      </nav>
      <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2 md:ml-0">
        <MovieSearch city={city.slug} cityName={city.name} />
        <div className="hidden md:block">
          <AuthButton />
        </div>
        <MobileMenu links={NAV} auth={<AuthButton />}>
          <Menu aria-hidden className="size-5" />
        </MobileMenu>
      </div>
    </header>
  );
}
