import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@mindspace/shared"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
