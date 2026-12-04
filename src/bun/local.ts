// `ai-wrapped` with no command: read the local session logs, then serve the
// wrapped to the user's own browser from 127.0.0.1.
//
// The server only answers on the loopback interface, checks the Host header
// (against DNS rebinding) and requires a per-run key that only the opened link
// carries, so other pages and other local users can't read the stats.
// Nothing leaves the machine unless the user presses "share".

import { join } from "node:path";
import { isWrappedRange, type WrappedRange } from "../shared/buildPayload";
import { decodeShareData, type SharePayload } from "../shared/shareData";
import { resolveAggregationTimeZone } from "./aggregator";
import { loadPayload } from "./headless";
import { runScan } from "./scan";
import { createShareLink } from "./share";
import { dailyStoreMissingActiveDimension, dailyStoreMissingHourDimension, dailyStoreMissingRepoDimension } from "./store";

const PORTS = [4747, 4748, 4749, 4750, 4751, 0];
const MAX_BODY = 4_000_000;

export interface LocalOptions {
  /** Folder with the built web app (index.html + assets). */
  appDir: string;
  open: boolean;
  scan: boolean;
  /** Repository names: hidden as codes by default; "ask" asks in the terminal. */
  repoNames: "ask" | "show" | "hide";
}

/** Ask in the terminal whether to hide repository names (default: hide). */
const askHideRepos = async (): Promise<boolean> => {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return true;
  const { createInterface } = await import("node:readline/promises");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question("  Hide repository names? They'll show as codes like 7f3a-c21e. (Y/n) ")).trim().toLowerCase();
    return !(answer === "n" || answer === "no" || answer === "н" || answer === "нет");
  } finally {
    rl.close();
  }
};

const randomKey = () => Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64url");

export const openInBrowser = (url: string) => {
  const command =
    process.platform === "darwin"
      ? ["open", url]
      : process.platform === "win32"
        ? ["cmd", "/c", "start", "", url.replace(/&/g, "^&")]
        : ["xdg-open", url];
  try {
    Bun.spawn(command, { stdin: "ignore", stdout: "ignore", stderr: "ignore" }).unref();
    return true;
  } catch {
    return false;
  }
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export const runLocal = async (options: LocalOptions) => {
  const index = Bun.file(join(options.appDir, "index.html"));
  if (!(await index.exists())) {
    throw new Error(`The web app is missing (${options.appDir}). Reinstall ai-wrapped or run \`bun run build\`.`);
  }

  const scan = async () => {
    const fullScan =
    (await dailyStoreMissingRepoDimension()) ||
    (await dailyStoreMissingHourDimension()) ||
    (await dailyStoreMissingActiveDimension());
    await runScan({ fullScan, timeZone: resolveAggregationTimeZone() });
  };

  if (options.scan) {
    console.log("  Reading your agent sessions (the first run can take a minute)...");
    await scan();
  }

  const key = randomKey();
  const cache = new Map<WrappedRange, Promise<SharePayload>>();
  const payloadFor = (range: WrappedRange) => {
    let entry = cache.get(range);
    if (!entry) {
      entry = loadPayload(range, { scan: false });
      cache.set(range, entry);
      entry.catch(() => cache.delete(range));
    }
    return entry;
  };

  let port = 0;
  const allowedHosts = () => new Set([`127.0.0.1:${port}`, `localhost:${port}`]);

  const handle = async (req: Request): Promise<Response> => {
    const host = req.headers.get("host") ?? "";
    if (!allowedHosts().has(host)) return new Response("Forbidden", { status: 403 });
    const url = new URL(req.url);

    if (url.pathname.startsWith("/api/")) {
      if (req.headers.get("x-aiw-key") !== key) return json({ error: "Forbidden" }, 403);

      if (url.pathname === "/api/payload" && req.method === "GET") {
        const range = url.searchParams.get("range") ?? "";
        if (!isWrappedRange(range)) return json({ error: "Unknown range" }, 400);
        try {
          return json({ payload: await payloadFor(range) });
        } catch {
          return json({ error: "Couldn't read your stats." }, 500);
        }
      }

      if (url.pathname === "/api/rescan" && req.method === "POST") {
        await scan();
        cache.clear();
        return json({ ok: true });
      }

      if (url.pathname === "/api/share" && req.method === "POST") {
        const text = await req.text();
        if (text.length > MAX_BODY) return json({ error: "Too large" }, 413);
        let body: { payload?: unknown; image?: unknown };
        try {
          body = JSON.parse(text) as typeof body;
        } catch {
          return json({ error: "Invalid request" }, 400);
        }
        if (typeof body.payload !== "string" || !decodeShareData(body.payload)) return json({ error: "Invalid payload" }, 400);
        const result = await createShareLink(body.payload, typeof body.image === "string" ? body.image : undefined);
        return json(result, "url" in result ? 200 : 502);
      }

      return json({ error: "Not found" }, 404);
    }

    // Static app. Paths are resolved inside appDir only.
    const path = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
    if (path.includes("..")) return new Response("Not found", { status: 404 });
    const file = Bun.file(join(options.appDir, path));
    if (await file.exists()) {
      return new Response(file, {
        headers: { "cache-control": path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-store" },
      });
    }
    return new Response(index, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  };

  let server: ReturnType<typeof Bun.serve> | null = null;
  for (const candidate of PORTS) {
    try {
      server = Bun.serve({ hostname: "127.0.0.1", port: candidate, maxRequestBodySize: MAX_BODY + 1024, fetch: handle });
      break;
    } catch {
      // Port taken; try the next one.
    }
  }
  if (!server) throw new Error("Couldn't start the local server.");
  port = server.port ?? 0;

  // Ask about repository names only when there are any.
  let showRepos = options.repoNames === "show";
  if (options.repoNames === "ask") {
    const hasRepos = await payloadFor("last365")
      .then((payload) => payload.topRepos.length > 0)
      .catch(() => false);
    if (hasRepos) {
      console.log("");
      showRepos = !(await askHideRepos());
    }
  }

  const link = `http://127.0.0.1:${port}/?key=${key}${showRepos ? "&repos=show" : "&repos=hide"}`;
  console.log("");
  console.log("  Your wrapped is ready:");
  console.log(`  \x1b[1m${link}\x1b[0m`);
  console.log("");
  console.log("  It runs on this computer only. Nothing is uploaded unless you press Share.");
  console.log("  Press Ctrl+C to stop.\n");
  if (options.open && !openInBrowser(link)) console.log("  Open the link above in your browser.\n");
  return server;
};
