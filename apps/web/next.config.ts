import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Transpile local workspace packages so their TS source is used directly
  transpilePackages: ["@vkm/core", "@vkm/db", "@vkm/validators", "@vkm/tokens"],
};

export default nextConfig;
