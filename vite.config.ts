import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

// The local web app that `ai-wrapped` serves from 127.0.0.1 (built into dist/).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  root: "src/mainview",
  publicDir: "../../public",
  build: {
    outDir: "../../dist",
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  resolve: {
    alias: [{ find: "@shared", replacement: fileURLToPath(new URL("./src/shared", import.meta.url)) }],
  },
});
