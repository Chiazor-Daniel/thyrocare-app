import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // pino ships its own transport workers; bundling it breaks them.
  serverExternalPackages: ["pino"],
  // Every route reads the session and a live SQLite file; there is no static shell to cache.
  cacheComponents: false,
  partialPrefetching: false,
  devIndicators: false,
  experimental: {
    // Lab reports may be up to 10 MB; the framework default of 1 MB rejects them first.
    serverActions: { bodySizeLimit: "12mb" },
  },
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
