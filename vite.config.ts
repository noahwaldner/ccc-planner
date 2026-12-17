import path from "node:path";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
  // `--mode docker` builds only the web app; server/index.ts serves it (see the Dockerfile).
  plugins: [react(), tailwindcss(), ...(mode === "docker" ? [] : [cloudflare()])],
  ...(mode === "docker" ? { build: { outDir: "dist/client" } } : {}),
  // Dev only: allow Cloudflare quick-tunnel hostnames (cloudflared tunnel --url …) to reach the dev server.
  server: {
    allowedHosts: [".trycloudflare.com"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@shared": path.resolve(__dirname, "./shared"),
    },
  },
}));
