import { defineConfig } from "vite";

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  // Use /DrunkOrchestra/ for production builds (GitHub Pages), / for dev server
  base: command === "build" ? "/DrunkOrchestra/" : "/",
  server: {
    port: 8080,
    open: true,
  },
}));
