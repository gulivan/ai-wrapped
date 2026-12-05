import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

// The offline wrapped as ONE html file (dist-site/wrapped.html): every chunk,
// stylesheet and font inlined, no network requests. The import page and the
// downloadable bundle fill in the data.

const r = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** Moves the built JS and CSS into the HTML file itself. */
const inlineEverything = (): Plugin => ({
  name: "inline-everything",
  enforce: "post",
  generateBundle(_options, bundle) {
    const html = Object.values(bundle).find((item) => item.type === "asset" && item.fileName.endsWith(".html"));
    if (!html || html.type !== "asset") return;
    let source = String(html.source);
    for (const [name, item] of Object.entries(bundle)) {
      if (item.type === "chunk" && item.isEntry) {
        // Everything is inlined: no chunks to preload.
        const code = item.code.replace(/__VITE_PRELOAD__/g, "void 0").replace(/<\/script/gi, "<\\/script");
        source = source.replace(new RegExp(`<script[^>]*src="[^"]*${item.fileName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*></script>`), () => `<script type="module">${code}</script>`);
        delete bundle[name];
      } else if (item.type === "asset" && item.fileName.endsWith(".css")) {
        source = source.replace(new RegExp(`<link[^>]*href="[^"]*${item.fileName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*>`), () => `<style>${String(item.source)}</style>`);
        delete bundle[name];
      }
    }
    html.source = source;
  },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), inlineEverything()],
  root: r("./src/standalone"),
  publicDir: false,
  base: "./",
  build: {
    outDir: r("./dist-site"),
    emptyOutDir: false,
    target: "es2022",
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    modulePreload: false,
    rollupOptions: {
      input: r("./src/standalone/wrapped.html"),
      output: { inlineDynamicImports: true },
    },
  },
  resolve: { alias: { "@shared": r("./src/shared") } },
});
