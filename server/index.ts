// AI Wrapped web server: landing page, share page and short share links.
//
//   POST /api/share        { payload, image? } -> { id, url }
//   GET  /api/share/:id    -> { payload }
//   GET  /s/:id            share page with the payload inlined and link-preview tags
//   GET  /og/:id.jpg       preview image uploaded with the share
//   GET  /demo             share page with the sample wrapped (STATIC_DIR/demo.txt)
//   GET  /healthz
//   everything else        static files from STATIC_DIR (the Vite site build)

import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join, normalize, resolve, sep } from "node:path";
import { decodeShareData, type SharePayload } from "../src/shared/shareData";
import { renderCard } from "./ogCard";

const PORT = Number(Bun.env.PORT ?? 3000);
const STATIC_DIR = resolve(Bun.env.STATIC_DIR ?? join(import.meta.dir, "..", "dist-site"));
const DATA_DIR = resolve(Bun.env.DATA_DIR ?? join(import.meta.dir, "..", ".data"));
const PUBLIC_ORIGIN = (Bun.env.PUBLIC_ORIGIN ?? `http://localhost:${PORT}`).replace(/\/+$/, "");

const MAX_BODY_BYTES = 4_000_000;
const MAX_PAYLOAD_CHARS = 400_000;
const MAX_IMAGE_BYTES = 1_000_000;
const RATE_LIMIT_PER_HOUR = Number(Bun.env.RATE_LIMIT_PER_HOUR ?? 30);
const ID_ALPHABET = "23456789abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";

/* ---------------- storage ---------------- */

mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(join(DATA_DIR, "shares.sqlite"), { create: true, strict: true });
db.run("PRAGMA journal_mode = WAL");
db.run(`CREATE TABLE IF NOT EXISTS shares (
  id TEXT PRIMARY KEY,
  digest TEXT NOT NULL UNIQUE,
  payload TEXT NOT NULL,
  image BLOB,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  views INTEGER NOT NULL DEFAULT 0
)`);

const insertShare = db.prepare(
  "INSERT INTO shares (id, digest, payload, image, title, description, created_at) VALUES ($id, $digest, $payload, $image, $title, $description, $created)",
);
const findByDigest = db.prepare<{ id: string; has_image: number }, { digest: string }>(
  "SELECT id, image IS NOT NULL AS has_image FROM shares WHERE digest = $digest",
);
const setImage = db.prepare("UPDATE shares SET image = $image WHERE id = $id");
const findShare = db.prepare<
  { payload: string; title: string; description: string; has_image: number },
  { id: string }
>("SELECT payload, title, description, image IS NOT NULL AS has_image FROM shares WHERE id = $id");
const findImage = db.prepare<{ image: Uint8Array | null }, { id: string }>("SELECT image FROM shares WHERE id = $id");
const countView = db.prepare("UPDATE shares SET views = views + 1 WHERE id = $id");
// Preview card drawn on the server for shares that came without an image (CLI, agents).
if (!db.query("PRAGMA table_info(shares)").all().some((column) => (column as { name: string }).name === "card")) {
  db.run("ALTER TABLE shares ADD COLUMN card BLOB");
}
const findCard = db.prepare<{ payload: string; card: Uint8Array | null }, { id: string }>("SELECT payload, card FROM shares WHERE id = $id");
const setCard = db.prepare("UPDATE shares SET card = $card WHERE id = $id");
const rendering = new Map<string, Promise<Uint8Array | null>>();

const cardFor = (id: string): Promise<Uint8Array | null> => {
  const row = findCard.get({ id });
  if (!row) return Promise.resolve(null);
  if (row.card) return Promise.resolve(new Uint8Array(row.card));
  let pending = rendering.get(id);
  if (!pending) {
    pending = (async () => {
      const data = decodeShareData(row.payload);
      if (!data) return null;
      const png = await renderCard(data);
      setCard.run({ id, card: png });
      return png;
    })()
      .catch((error) => {
        console.error("card render failed", id, error instanceof Error ? error.message : "unknown");
        return null;
      })
      .finally(() => rendering.delete(id));
    rendering.set(id, pending);
  }
  return pending;
};

const newId = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let id = "";
  for (const byte of bytes) id += ID_ALPHABET[byte % ID_ALPHABET.length];
  return id;
};

/* ---------------- helpers ---------------- */

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

/** JSON that is safe inside a <script> tag. */
const scriptJson = (value: unknown) =>
  JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

const compact = (value: number, currency = false) =>
  new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
    ...(currency ? { style: "currency", currency: "USD" } : {}),
  }).format(Math.max(0, value));

const describe = (payload: SharePayload): { title: string; description: string } => {
  const period = payload.range.startsWith("year:")
    ? `${payload.range.slice(5)} Wrapped`
    : ({ last7: "My week in AI", last30: "My month in AI", last90: "My quarter in AI", last365: "My year in AI" } as Record<
        string,
        string
      >)[payload.range] ?? "My AI Wrapped";
  const topAgent = [...payload.agentBreakdown].sort((a, b) => b.tokens - a.tokens)[0];
  const title = `${period} · ${compact(payload.totalTokens)} tokens`;
  const parts = [
    `${compact(payload.totalSessions)} sessions`,
    `${compact(payload.totalCostUsd, true)} spent`,
    `${payload.activeDays} active days`,
  ];
  if (topAgent) parts.push(`mostly ${topAgent.label}`);
  return { title, description: parts.join(" · ") };
};

const isJpeg = (bytes: Uint8Array) => bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

/* ---------------- rate limit ---------------- */

const hits = new Map<string, number[]>();
const limited = (ip: string): boolean => {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= RATE_LIMIT_PER_HOUR) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  return false;
};
setInterval(() => {
  const now = Date.now();
  for (const [ip, times] of hits) if (times.every((t) => now - t >= 3_600_000)) hits.delete(ip);
}, 600_000).unref();

const clientIp = (req: Request, server: Bun.Server<unknown>) =>
  req.headers.get("cf-connecting-ip") ??
  req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
  server.requestIP(req)?.address ??
  "unknown";

/* ---------------- static files ---------------- */

const shareTemplate = async () => Bun.file(join(STATIC_DIR, "share", "index.html")).text();

const staticFile = async (pathname: string): Promise<Response | null> => {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const target = normalize(join(STATIC_DIR, decoded));
  if (target !== STATIC_DIR && !target.startsWith(STATIC_DIR + sep)) return null;
  for (const candidate of [target, join(target, "index.html")]) {
    const file = Bun.file(candidate);
    if (await file.exists()) {
      const immutable = decoded.startsWith("/assets/");
      return new Response(file, {
        headers: {
          "cache-control": immutable ? "public, max-age=31536000, immutable" : "public, max-age=600",
          "x-content-type-options": "nosniff",
        },
      });
    }
  }
  return null;
};

/* ---------------- handlers ---------------- */

const createShare = async (req: Request, server: Bun.Server<unknown>) => {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return json({ error: "Too large" }, 413);
  if (limited(clientIp(req, server))) return json({ error: "Too many shares, try again later" }, 429);

  let body: { payload?: unknown; image?: unknown };
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) return json({ error: "Too large" }, 413);
    body = JSON.parse(text) as typeof body;
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const payload = body.payload;
  if (typeof payload !== "string" || payload.length === 0 || payload.length > MAX_PAYLOAD_CHARS) {
    return json({ error: "Invalid payload" }, 400);
  }
  const decoded = decodeShareData(payload);
  if (!decoded) return json({ error: "Invalid payload" }, 400);

  let image: Uint8Array | null = null;
  if (typeof body.image === "string" && body.image.length > 0) {
    const bytes = Buffer.from(body.image, "base64");
    if (bytes.length <= MAX_IMAGE_BYTES && isJpeg(bytes)) image = bytes;
  }

  const digest = new Bun.CryptoHasher("sha256").update(payload).digest("hex");
  const existing = findByDigest.get({ digest });
  if (existing) {
    if (!existing.has_image && image) setImage.run({ id: existing.id, image });
    return json({ id: existing.id, url: `${PUBLIC_ORIGIN}/s/${existing.id}` });
  }

  const { title, description } = describe(decoded);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const id = newId();
    try {
      insertShare.run({ id, digest, payload, image, title, description, created: Date.now() });
      return json({ id, url: `${PUBLIC_ORIGIN}/s/${id}` }, 201);
    } catch (error) {
      if (!String(error).includes("UNIQUE")) throw error;
    }
  }
  return json({ error: "Could not create link" }, 500);
};

/** The share page with a payload inlined and link-preview tags filled in. */
const renderShare = (
  template: string,
  page: { payload: string; title: string; description: string; url: string; image: string },
) => {
  const { url, image } = page;
  const title = escapeHtml(page.title);
  const description = escapeHtml(page.description);
  return template
    .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
    .replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${description}" />`)
    .replace(/<meta property="og:title"[^>]*>/, `<meta property="og:title" content="${title}" />`)
    .replace(/<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${description}" />`)
    .replace(
      /<meta property="og:image"[^>]*>/,
      `<meta property="og:image" content="${image}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:url" content="${url}" />
    <meta name="twitter:image" content="${image}" />
    <link rel="canonical" href="${url}" />`,
    )
    .replace("<!--share-data-->", `<script>window.__AIW_SHARE__=${scriptJson({ payload: page.payload })}</script>`);
};

const sharePage = async (id: string) => {
  const row = findShare.get({ id });
  const template = await shareTemplate();
  if (!row) {
    return new Response(template.replace(/<title>[^<]*<\/title>/, "<title>Not found · AI Wrapped</title>"), {
      status: 404,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
  countView.run({ id });
  const html = renderShare(template, {
    payload: row.payload,
    title: row.title,
    description: row.description,
    url: `${PUBLIC_ORIGIN}/s/${id}`,
    image: row.has_image ? `${PUBLIC_ORIGIN}/og/${id}.jpg` : `${PUBLIC_ORIGIN}/og/${id}.png`,
  });
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" },
  });
};

const demoPage = async () => {
  const file = Bun.file(join(STATIC_DIR, "demo.txt"));
  if (!(await file.exists())) return sharePage("");
  const html = renderShare(await shareTemplate(), {
    payload: (await file.text()).trim(),
    title: "AI Wrapped demo",
    description: "What your year in AI coding looks like, wrapped. Sample data.",
    url: `${PUBLIC_ORIGIN}/demo`,
    image: `${PUBLIC_ORIGIN}/og.jpg`,
  });
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=600" },
  });
};

const ID_PATTERN = /^[A-Za-z0-9]{4,32}$/;

const server = Bun.serve({
  port: PORT,
  hostname: Bun.env.HOST ?? "0.0.0.0",
  maxRequestBodySize: MAX_BODY_BYTES + 1024,
  routes: {
    "/healthz": () => json({ ok: true }),
    "/api/share": {
      POST: (req, srv) => createShare(req, srv),
    },
    "/api/share/:id": {
      GET: (req) => {
        const id = req.params.id;
        if (!ID_PATTERN.test(id)) return json({ error: "Not found" }, 404);
        const row = findShare.get({ id });
        return row
          ? json({ payload: row.payload }, 200, { "cache-control": "public, max-age=300" })
          : json({ error: "Not found" }, 404);
      },
    },
    "/demo": () => demoPage(),
    "/s/:id": (req) => {
      const id = req.params.id.replace(/\/$/, "");
      return ID_PATTERN.test(id) ? sharePage(id) : sharePage("");
    },
    "/og/:file": async (req) => {
      const card = req.params.file.match(/^([A-Za-z0-9]{4,32})\.png$/);
      if (card) {
        const png = await cardFor(card[1] as string);
        if (!png) return new Response("Not found", { status: 404 });
        return new Response(new Uint8Array(png), {
          headers: { "content-type": "image/png", "cache-control": "public, max-age=31536000, immutable" },
        });
      }
      const match = req.params.file.match(/^([A-Za-z0-9]{4,32})\.jpg$/);
      const row = match ? findImage.get({ id: match[1] }) : null;
      if (!row?.image) return new Response("Not found", { status: 404 });
      return new Response(new Uint8Array(row.image), {
        headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000, immutable" },
      });
    },
  },
  async fetch(req) {
    if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
    const { pathname } = new URL(req.url);
    const file = await staticFile(pathname);
    if (file) return file;
    const notFound = Bun.file(join(STATIC_DIR, "index.html"));
    return new Response((await notFound.exists()) ? notFound : "Not found", {
      status: 404,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  },
  error(error) {
    console.error("[server]", error instanceof Error ? error.message : "request failed");
    return json({ error: "Server error" }, 500);
  },
});

console.log(`[server] listening on ${server.url} (static: ${STATIC_DIR})`);
