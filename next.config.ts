import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // tldraw ships large ESM bundles; transpile them for Next
  transpilePackages: ["tldraw", "@tldrawassets", "react-is", "use-sync-external-store"],
  experimental: {
    // tldraw uses Wasm; ensure proper handling
    serverActions: {
      bodySizeLimit: "10mb",
    },
  },
  webpack: (config) => {
    // tldraw may import node-only modules under SSR; alias them to empty on client
    config.resolve.alias = {
      ...(config.resolve.alias || {}),
    };
    return config;
  },
};

export default nextConfig;
