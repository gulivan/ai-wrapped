import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { existsSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { electrobunViteAliases } from "./.hutch/devkit/api/config/electrobun-vite";

const devkitRoot = fileURLToPath(new URL("./.hutch/devkit", import.meta.url));
if (!existsSync(devkitRoot)) {
  throw new Error("Electrobun devkit missing. Run `bunx electrobun sync` first.");
}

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
    alias: [
      ...electrobunViteAliases(devkitRoot),
      { find: "@shared", replacement: fileURLToPath(new URL("./src/shared", import.meta.url)) },
    ],
  },
});
