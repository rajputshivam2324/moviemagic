// Shared Clerk-key detection — the site renders without auth until keys are pasted.
export const CLERK_KEY = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "";
