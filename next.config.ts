import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every route reads the session and a live SQLite file; there is no static shell to cache.
  cacheComponents: false,
  partialPrefetching: false,
  devIndicators: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
