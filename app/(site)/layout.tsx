import type { Viewport } from "next";
import { Header } from "@/components/site/header";
import { Footer } from "@/components/site/footer";

export const viewport: Viewport = { themeColor: "#080706" };

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Header />
      <main className="flex-1">{children}</main>
      <Footer />
    </>
  );
}
