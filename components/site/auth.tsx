"use client";

// Clerk runs only once keys are pasted into .env.local — until then the site
// renders without auth surfaces and nothing throws.
import { ClerkProvider, SignedIn, SignedOut, SignInButton, UserButton } from "@clerk/nextjs";
import type { ReactNode } from "react";
import { CLERK_KEY as KEY } from "./auth-keys";

export function AuthProvider({ children }: { children: ReactNode }) {
  if (!KEY) return <>{children}</>;
  return <ClerkProvider>{children}</ClerkProvider>;
}

export function AuthButton() {
  if (!KEY) return null;
  return (
    <>
      <SignedOut>
        <SignInButton mode="modal">
          <button className="inline-flex h-9 items-center rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/85 active:translate-y-px">
            Sign in
          </button>
        </SignInButton>
      </SignedOut>
      <SignedIn>
        <UserButton afterSignOutUrl="/" />
      </SignedIn>
    </>
  );
}
