import type { MetadataRoute } from "next";
import { BLOCKED_CRAWLERS } from "@/lib/bots";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      // one show is gone in days and there are thousands: only film pages are worth indexing
      { userAgent: "*", allow: "/", disallow: ["/api/", "/go/", "/shows/", "/wallet", "/sign-in", "/sign-up"] },
      { userAgent: BLOCKED_CRAWLERS, disallow: "/" },
    ],
  };
}
