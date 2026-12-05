import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Runs the real server against a temp database. Needs the site build
// (dist-site) for page templates; `bun run build:web` makes it.

type Server = { origin: string; dataDir: string; stop: () => void };

const start = async (env: Record<string, string> = {}): Promise<Server> => {
  const dataDir = mkdtempSync(join(tmpdir(), "aiw-server-"));
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  const proc = Bun.spawn(["bun", join(import.meta.dir, "index.ts")], {
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir, PUBLIC_ORIGIN: `http://127.0.0.1:${port}`, ...env },
    stdout: "ignore",
    stderr: "ignore",
  });
  const origin = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i += 1) {
    if (await fetch(`${origin}/healthz`).then((r) => r.ok).catch(() => false)) break;
    await Bun.sleep(100);
  }
  return { origin, dataDir, stop: () => { proc.kill(); rmSync(dataDir, { recursive: true, force: true }); } };
};

const wrapped = {
  aiw: 1,
  author: "ChatGPT",
  period: { year: 2026 },
  usage: { conversations: 214 },
  topics: [{ name: "Product strategy", share: 28 }],
  insights: ["<script>alert(1)</script> late-night questions"],
  archetype: { name: "The Builder-Strategist" },
};

const post = (server: Server, body: unknown) =>
  fetch(`${server.origin}/api/share`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

let server: Server;
beforeAll(async () => {
  server = await start({ RATE_LIMIT_PER_HOUR: "1000" });
});
afterAll(() => server.stop());

describe("share API", () => {
  test("publish from the input format, read it back, delete it", async () => {
    const created = await post(server, { wrapped });
    expect(created.status).toBe(201);
    const body = (await created.json()) as { id: string; url: string; deleteToken: string; expiresAt: null };
    expect(body.url).toBe(`${server.origin}/s/${body.id}`);
    expect(body.deleteToken.length).toBeGreaterThan(20);
    expect(body.expiresAt).toBeNull();

    const read = await fetch(`${server.origin}/api/share/${body.id}`);
    expect(read.status).toBe(200);

    // The page: partial data never claims "0 tokens"; markup in text stays inert.
    const page = await (await fetch(body.url)).text();
    expect(page).toContain("2026 Wrapped · The Builder-Strategist");
    expect(page).toContain("214 conversations");
    expect(page).not.toContain("0 tokens");
    expect(page).not.toContain("<script>alert(1)</script>");
    expect(page).toContain(`/og/${body.id}.png`);

    const card = await fetch(`${server.origin}/og/${body.id}.png`);
    expect(card.status).toBe(200);
    expect(card.headers.get("content-type")).toBe("image/png");

    // Same wrapped again: same link, no second token.
    const again = (await (await post(server, { wrapped })).json()) as { id: string; existing?: boolean; deleteToken?: string };
    expect(again).toMatchObject({ id: body.id, existing: true });
    expect(again.deleteToken).toBeUndefined();

    const wrong = await fetch(`${server.origin}/api/share/${body.id}`, { method: "DELETE", headers: { "x-delete-token": "nope" } });
    expect(wrong.status).toBe(403);
    const missing = await fetch(`${server.origin}/api/share/${body.id}`, { method: "DELETE" });
    expect(missing.status).toBe(403);
    const removed = await fetch(`${server.origin}/api/share/${body.id}`, { method: "DELETE", headers: { "x-delete-token": body.deleteToken } });
    expect(removed.status).toBe(204);
    expect((await fetch(`${server.origin}/api/share/${body.id}`)).status).toBe(404);
    expect((await fetch(`${server.origin}/og/${body.id}.png`)).status).toBe(404);
  }, 30_000);

  test("expiry: the link answers until it expires, then it's gone", async () => {
    const body = (await (await post(server, { wrapped, expiresInDays: 7 })).json()) as { id: string; expiresAt: string };
    expect(Date.parse(body.expiresAt) - Date.now()).toBeGreaterThan(6.9 * 86_400_000);
    expect((await fetch(`${server.origin}/api/share/${body.id}`)).status).toBe(200);
    const db = new Database(join(server.dataDir, "shares.sqlite"));
    db.run("UPDATE shares SET expires_at = ? WHERE id = ?", [Date.now() - 1000, body.id]);
    db.close();
    expect((await fetch(`${server.origin}/api/share/${body.id}`)).status).toBe(404);
    expect((await fetch(`${server.origin}/s/${body.id}`)).status).toBe(404);
  }, 30_000);

  test("rejects bad input with reasons", async () => {
    const empty = await post(server, { wrapped: { title: "only a title" } });
    expect(empty.status).toBe(400);
    expect(((await empty.json()) as { details: string[] }).details[0]).toContain("Nothing to show");
    expect((await post(server, { wrapped, expiresInDays: 0 })).status).toBe(400);
    expect((await post(server, { wrapped, expiresInDays: 9999 })).status).toBe(400);
    expect((await post(server, { payload: "not-a-payload" })).status).toBe(400);
    expect((await post(server, "nope")).status).toBe(400);
    const notJson = await fetch(`${server.origin}/api/share`, { method: "POST", body: "{" });
    expect(notJson.status).toBe(400);
  }, 30_000);

  test("static agent files are served", async () => {
    for (const path of ["/schema.json", "/openapi.json", "/examples/chatgpt-partial.json"]) {
      const response = await fetch(`${server.origin}${path}`);
      expect(response.status).toBe(200);
      await response.json();
    }
    expect((await fetch(`${server.origin}/import`)).status).toBe(200);
    expect((await fetch(`${server.origin}/wrapped.html`)).status).toBe(200);
  }, 30_000);
});

test("rate limit: too many publishes from one address get 429", async () => {
  const limited = await start({ RATE_LIMIT_PER_HOUR: "2" });
  try {
    const statuses = [];
    for (let i = 0; i < 3; i += 1) statuses.push((await post(limited, { wrapped: { ...wrapped, title: `t${i}` } })).status);
    expect(statuses).toEqual([201, 201, 429]);
  } finally {
    limited.stop();
  }
}, 30_000);

test("only traffic through Cloudflare is served", async () => {
  const direct = await fetch(`${server.origin}/healthz`.replace("/healthz", "/"), { headers: { "x-forwarded-for": "8.8.8.8" } });
  expect(direct.status).toBe(403);
  const forged = await post(server, { wrapped }).then(() =>
    fetch(`${server.origin}/api/share`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "8.8.8.8", "cf-connecting-ip": "1.2.3.4" },
      body: JSON.stringify({ wrapped }),
    }),
  );
  expect(forged.status).toBe(403);
  const viaEdge = await fetch(`${server.origin}/`, { headers: { "x-forwarded-for": "162.158.1.2", "cf-connecting-ip": "5.6.7.8" } });
  expect(viaEdge.status).toBe(200);
  // Health checks from inside the host carry no forwarding header.
  expect((await fetch(`${server.origin}/healthz`)).status).toBe(200);
}, 30_000);
