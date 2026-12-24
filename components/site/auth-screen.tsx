import Link from "next/link";
import { SignIn, SignUp } from "@clerk/nextjs";
import { CLERK_KEY as KEY } from "./auth-keys";

export const dynamic = "force-dynamic";

const appearance = {
  variables: {
    // Clerk parses these itself, so they are the palette's values, not var()
    colorPrimary: "#FF3414",
    colorTextOnPrimaryBackground: "#080706",
    colorBackground: "#171412",
    colorText: "#F3EEE3",
    colorTextSecondary: "#A39A8C",
    colorNeutral: "#F3EEE3",
    colorInputBackground: "#080706",
    colorInputText: "#F3EEE3",
    borderRadius: "0.375rem",
    fontFamily: "var(--font-anek)",
  },
};

export function AuthScreen({ mode }: { mode: "sign-in" | "sign-up" }) {
  return (
    <div data-paper="black" className="min-h-screen pt-8 pb-20">
      <div className="wrap grid grid-cols-[minmax(0,1fr)] justify-items-center gap-8 text-center">
        {!KEY ? (
          <>
            <h1 className="type-poster max-w-4xl text-[clamp(3.25rem,11vw,9rem)] uppercase">Accounts are not switched on</h1>
            <div data-paper="bone" className="torn w-full max-w-xl rounded-t-md px-6 pt-6 pb-9 text-left">
              <p className="text-xl leading-snug font-bold">You do not need one. Your saved cards work without an account.</p>
              <p className="mt-3">They are kept in a cookie on this device, and every price on the site already uses them.</p>
              <div className="mt-5 flex flex-wrap gap-3">
                <Link href="/wallet" className="inline-flex min-h-12 items-center rounded-md bg-ink px-5 font-bold text-on-ink">
                  Add your cards
                </Link>
                <Link href="/" className="inline-flex min-h-12 items-center rounded-md border-2 border-ink px-5 font-bold">
                  See films
                </Link>
              </div>
              {process.env.NODE_ENV !== "production" && (
                <p className="perf mt-6 pt-4 text-sm break-words">
                  Running this locally: add NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY to .env.local, then restart.
                </p>
              )}
            </div>
          </>
        ) : (
          <>
            <h1 className="type-poster text-[clamp(3.25rem,11vw,8rem)] uppercase">{mode === "sign-in" ? "Sign in" : "Create account"}</h1>
            <div className="max-w-full">
              {mode === "sign-in" ? (
                <SignIn signUpUrl="/sign-up" fallbackRedirectUrl="/" appearance={appearance} />
              ) : (
                <SignUp signInUrl="/sign-in" fallbackRedirectUrl="/" appearance={appearance} />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
