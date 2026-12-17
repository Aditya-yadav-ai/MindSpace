import path from "node:path";
import { crx } from "@crxjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import manifest from "./manifest.config.js";

export default defineConfig({
  plugins: [react(), tailwindcss(), crx({ manifest })],
  resolve: {
    alias: {
      "@mindspace/shared": path.resolve(__dirname, "../../packages/shared/src/index.ts"),
    },
  },
  optimizeDeps: {
    include: ["@mindspace/shared", "zod"],
  },
  ssr: {
    noExternal: ["@mindspace/shared"],
  },
  build: {
    outDir: "dist",
    emptyOutDir: !process.argv.includes("--watch"),
    minify: true,
    sourcemap: false,
  },
});
