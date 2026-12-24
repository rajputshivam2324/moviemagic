import type { Metadata } from "next";
import { Anek_Latin } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/components/site/auth";

const anek = Anek_Latin({
  subsets: ["latin", "latin-ext"], // latin-ext carries the ₹ glyph
  axes: ["wdth"],
  variable: "--font-anek",
  display: "swap",
});

export const metadata: Metadata = {
  title: "MovieMagic: the cheapest way to book movie tickets",
  description:
    "Pick your seats and see every gift card, card offer and code that makes them cheaper on PVR, District and BookMyShow.",
  openGraph: {
    title: "MovieMagic: the cheapest way to book movie tickets",
    description: "Pick your seats and see every discount that makes them cheaper.",
    type: "website",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${anek.variable} flex min-h-screen flex-col antialiased`}>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
