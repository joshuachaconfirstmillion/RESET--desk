/// <reference types="vitest" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// GitHub Pages project site: https://joshuachaconfirstmillion.github.io/RESET--desk/
const pagesBase = "/RESET--desk/";

export default defineConfig({
  base: pagesBase,
  plugins: [react()],
  build: { outDir: "site", emptyOutDir: true },
  test: { environment: "jsdom", globals: true },
});
