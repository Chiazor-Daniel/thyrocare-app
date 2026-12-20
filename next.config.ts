import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Docker image runs `node server.js` from this self-contained output.
  output: "standalone",
  // Demo lab images are read at runtime, not imported, so tracing cannot see them.
  outputFileTracingIncludes: {
    "/**": ["./fixtures/**/*"],
    // pdfkit reads its font metrics from disk when a report is built.
    "/api/report": ["./node_modules/pdfkit/js/data/**/*"],
  },
  // pino ships its own transport workers; bundling it breaks them.
  serverExternalPackages: ["pino", "pdfkit"],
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
