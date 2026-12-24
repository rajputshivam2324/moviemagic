import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { CLERK_KEY } from "@/components/site/auth-keys";
import { fromOurPages, isBlockedBot } from "@/lib/bots";

// Protected routes (none yet beyond the saved-profile area, added when sign-in ships value).
const isProtected = createRouteMatcher([]);

const withClerk = CLERK_KEY
  ? clerkMiddleware(async (auth, req) => {
      if (isProtected(req)) await auth.protect();
    })
  : null;

const refuse = () => new NextResponse("Automated requests are not allowed.", { status: 403, headers: { "Cache-Control": "no-store" } });

export default function middleware(req: NextRequest, event: NextFetchEvent) {
  const path = req.nextUrl.pathname;
  if (path.startsWith("/api/cron/")) return NextResponse.next(); // has its own secret
  if (isBlockedBot(req.headers.get("user-agent"))) return refuse();
  // the API reads District and the database on demand: only our own pages may call it
  if (path.startsWith("/api/") && !fromOurPages(req.headers, req.headers.get("host") ?? "")) return refuse();
  return withClerk ? withClerk(req, event) : NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next|.*\\..*).*)", "/", "/(api|trpc)(.*)"],
};
