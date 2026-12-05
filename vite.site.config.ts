import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

// Landing page (/), share page (/share/, /s/:id via the share server) and /import.
// The offline single-file wrapped is built by vite.standalone.config.ts.

function umamiPlugin(): Plugin {
  const websiteId = process.env.VITE_UMAMI_WEBSITE_ID;
  return {
    name: "umami",
    transformIndexHtml(html) {
      if (!websiteId || !/^[0-9a-f-]{36}$/i.test(websiteId)) return html;
      return html.replace(
        "</head>",
        `  <script defer src="https://cloud.umami.is/script.js" data-website-id="${websiteId}" data-auto-track="false"></script>
  <script>addEventListener('load',()=>{if(window.umami)umami.track(p=>({...p,url:location.pathname.startsWith('/s/')?'/s/:id':location.pathname}))})</script>
  </head>`,
      );
    },
  };
}

const r = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss(), umamiPlugin()],
  root: r("./src/site"),
  publicDir: r("./src/site/public"),
  base: "/",
  build: {
    outDir: r("./dist-site"),
    emptyOutDir: true,
    target: "es2022",
    rollupOptions: {
      input: {
        main: r("./src/site/index.html"),
        share: r("./src/site/share/index.html"),
        import: r("./src/site/import/index.html"),
      },
    },
  },
  resolve: {
    alias: {
      "@shared": r("./src/shared"),
    },
  },
});
