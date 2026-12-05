# AI Wrapped web: landing page, share page and short share links.
FROM oven/bun:1.3 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts
COPY tsconfig.json vite.site.config.ts vite.standalone.config.ts LICENSE ./
COPY src ./src
COPY scripts ./scripts
ARG VITE_UMAMI_WEBSITE_ID=""
ENV VITE_UMAMI_WEBSITE_ID=$VITE_UMAMI_WEBSITE_ID
# Coolify passes the commit; it ends up in /bundle.json.
ARG SOURCE_COMMIT=""
ENV SOURCE_COMMIT=$SOURCE_COMMIT
# Site, the offline single-file wrapped (/wrapped.html) and the bundle (/bundle.tar.gz).
RUN bun run build:web

FROM oven/bun:1.3-slim
WORKDIR /app
COPY --from=build /app/node_modules/lz-string ./node_modules/lz-string
COPY --from=build /app/node_modules/@resvg/resvg-wasm ./node_modules/@resvg/resvg-wasm
COPY --from=build /app/dist-site ./dist-site
COPY src/shared ./src/shared
COPY server ./server
ENV NODE_ENV=production \
    PORT=3000 \
    STATIC_DIR=/app/dist-site \
    DATA_DIR=/data \
    PUBLIC_ORIGIN=https://ai-wrapped.com
RUN mkdir -p /data && chown bun:bun /data
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD bun -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
USER bun
CMD ["bun", "server/index.ts"]
