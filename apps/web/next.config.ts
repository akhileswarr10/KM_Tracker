import path from "node:path";
import type { NextConfig } from "next";
import { buildSecurityHeaders } from "./src/lib/security-headers";

// Load monorepo root .env when running next dev/build from apps/web
try {
  process.loadEnvFile(path.resolve(__dirname, "../../.env"));
} catch {
  // Ignore when .env is absent (env vars provided by host/CI)
}

const nextConfig: NextConfig = {
  // Trace hoisted workspace dependencies from the monorepo root for serverless builds
  outputFileTracingRoot: path.join(__dirname, "../../"),
  // Transpile local workspace packages so their TS source is used directly
  transpilePackages: ["@vkm/core", "@vkm/db", "@vkm/validators", "@vkm/tokens"],
  // Keep native binary addons and worker-based loggers out of Webpack/client bundles
  serverExternalPackages: ["@node-rs/argon2", "@prisma/client", "pino"],
  async headers() {
    return [
      {
        source: "/(.*)",
        // Per-request nonce CSP is applied in src/middleware.ts
        headers: buildSecurityHeaders(process.env.NODE_ENV === "production", {
          includeCsp: false,
        }),
      },
    ];
  },
  webpack: (config, { isServer }) => {
    if (isServer) {
      if (Array.isArray(config.externals)) {
        config.externals.push("@node-rs/argon2");
      } else {
        config.externals = [config.externals, "@node-rs/argon2"];
      }
    }
    return config;
  },
};

export default nextConfig;
