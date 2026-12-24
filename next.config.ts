import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "cdn.district.in" },
      { protocol: "https", hostname: "**.bmscdn.com" },
      { protocol: "https", hostname: "**.pvrcinemas.com" },
      { protocol: "https", hostname: "images.pvrcinemas.com" },
    ],
  },
};

export default nextConfig;
