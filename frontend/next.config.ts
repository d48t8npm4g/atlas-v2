import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  distDir: process.env.ATLAS_NEXT_DIST_DIR || ".next",
  allowedDevOrigins: ["127.0.0.1"],
  turbopack: {
    root: __dirname,
  },
};

export default nextConfig;
