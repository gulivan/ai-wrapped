// Browser checks for the agent workflows (run: bun run test:e2e).
// Needs `bun run build:web` and a Chromium for Playwright (`bunx playwright install chromium`).
//
//  1. Import link (#z=) from a partial ChatGPT history, on a phone: renders the
//     real stories, plays music after the start screen, hides unknown numbers,
//     taps move between stories, publishes only after confirming, deletes.
//  2. The offline HTML file from the bundle's generator, opened from file://
//     with the network blocked: renders, animates, plays music, makes no requests.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, devices, type Page } from "playwright";
import { compressedImportLink } from "../src/shared/wrappedInput";

const root = join(import.meta.dir, "..");
const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
const check = (name: string, ok: boolean, detail?: string) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
};

const tmp = mkdtempSync(join(tmpdir(), "aiw-e2e-"));
const port = 21_000 + Math.floor(Math.random() * 9000);
const origin = `http://127.0.0.1:${port}`;
const server = Bun.spawn(["bun", join(root, "server/index.ts")], {
  env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: tmp, PUBLIC_ORIGIN: origin, STATIC_DIR: join(root, "dist-site"), RATE_LIMIT_PER_HOUR: "1000" },
  stdout: "ignore",
  stderr: "ignore",
});
for (let i = 0; i < 100 && !(await fetch(`${origin}/healthz`).then((r) => r.ok).catch(() => false)); i += 1) await Bun.sleep(100);

const browser = await chromium.launch({
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
});

const startWithSound = async (page: Page) => {
  await page.locator(".w-gate .w-pill-solid").click();
  await page.waitForFunction(() => document.querySelector("[data-sound-button]")?.getAttribute("data-playing") === "true", null, { timeout: 15_000 });
};
const storyCount = (page: Page) => page.locator(".w-progress > *").count();
const activeIndex = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll(".w-progress > *")].findIndex((n) => n.getAttribute("data-state") === "active"));
/** Software rendering (no GPU) is slow: wait for the story instead of a fixed time. */
const waitActive = (page: Page, index: number) =>
  page
    .waitForFunction(
      (i) => [...document.querySelectorAll(".w-progress > *")].findIndex((n) => n.getAttribute("data-state") === "active") === i,
      index,
      { timeout: 20_000 },
    )
    .then(() => true)
    .catch(() => false);

try {
  /* ---------- 1. import link on a phone ---------- */
  const input = await Bun.file(join(root, "src/site/public/examples/chatgpt-partial.json")).json();
  const link = (await compressedImportLink(input, origin)).replace("https://ai-wrapped.com", origin);
  check("import link fits in a chat message", link.length < 8000, `${link.length} chars`);

  const phone = await browser.newContext({ ...devices["iPhone 13"], hasTouch: true });
  const page = await phone.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") posts.push(request.url());
  });
  await page.goto(link, { waitUntil: "networkidle" });
  await page.waitForSelector(".w-gate", { timeout: 15_000 });
  await startWithSound(page);
  check("music plays after the start screen (phone)", true);

  const stories = await storyCount(page);
  // intro, topics, models, cloud (ChatGPT), activity (months), highlights, archetype, outro
  check("only stories with data are shown", stories === 8, `${stories} stories`);
  await page.waitForFunction(() => document.body.innerText.includes("214"), null, { timeout: 15_000 }).catch(() => undefined);
  const intro = await page.locator("body").innerText();
  check("unknown numbers aren't shown as zero", !/\b0 tokens\b|\$0(\.00)?\b/.test(intro));
  check("intro shows the known conversations", intro.includes("214"));
  check("nothing was uploaded before publishing", posts.length === 0, posts.join(", "));

  // Tap the right half to move on, left half to go back.
  const box = page.viewportSize() ?? { width: 390, height: 844 };
  await page.touchscreen.tap(box.width * 0.8, box.height * 0.6);
  check("tapping the right half moves forward", await waitActive(page, 1), `active ${await activeIndex(page)}`);
  await page.touchscreen.tap(box.width * 0.2, box.height * 0.6);
  check("tapping the left half goes back", await waitActive(page, 0), `active ${await activeIndex(page)}`);

  const canvases = await page.locator("canvas").count();
  check("animated backgrounds render", canvases > 0, `${canvases} canvas`);

  // Publish: confirm dialog, then a link that works, then delete it.
  await page.getByRole("button", { name: "Publish" }).first().click();
  await page.waitForSelector(".w-dialog");
  check("publishing asks first", posts.length === 0);
  await page.locator(".w-import-select").selectOption("7");
  await page.locator(".w-dialog .w-pill-solid").click();
  await page.keyboard.press("End");
  await waitActive(page, stories - 1);
  const linkLocator = page.locator(".w-import-link");
  await linkLocator.waitFor({ timeout: 15_000 });
  const shareUrl = (await linkLocator.textContent()) ?? "";
  const id = shareUrl.split("/s/")[1] ?? "";
  const published = await fetch(`${origin}/api/share/${id}`);
  check("publish gives a working public link", published.status === 200, shareUrl);
  const sharePage = await (await fetch(shareUrl)).text();
  check("the share page describes only known numbers", sharePage.includes("214 conversations") && !sharePage.includes("0 tokens"));
  await page.getByRole("button", { name: "Delete link" }).click();
  await page.waitForTimeout(1000);
  check("delete removes the link", (await fetch(`${origin}/api/share/${id}`)).status === 404);
  check("no page errors (phone)", errors.length === 0, errors.join(" | "));
  await phone.close();

  /* ---------- 2. offline HTML from the bundle ---------- */
  const html = join(tmp, "ai-wrapped.html");
  const generated = Bun.spawnSync(["python3", join(root, "scripts/bundle/generate.py"), join(root, "src/site/public/examples/full.json"), "-o", html], {
    cwd: join(root, "dist-site"),
  });
  // generate.py reads wrapped.html next to itself; run the bundled copy instead.
  if (generated.exitCode !== 0) {
    const dir = join(tmp, "bundle");
    Bun.spawnSync(["mkdir", "-p", dir]);
    Bun.spawnSync(["tar", "-xzf", join(root, "dist-site/bundle.tar.gz"), "-C", dir]);
    const again = Bun.spawnSync(["python3", join(dir, "ai-wrapped/generate.py"), join(root, "src/site/public/examples/full.json"), "-o", html]);
    check("bundle generator writes the HTML file", again.exitCode === 0, again.stderr.toString().trim());
  } else check("bundle generator writes the HTML file", true);

  const offline = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const requests: string[] = [];
  await offline.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("file:") || url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
    requests.push(url);
    return route.abort();
  });
  const off = await offline.newPage();
  const offErrors: string[] = [];
  off.on("pageerror", (error) => offErrors.push(error.message));
  await off.goto(`file://${html}`);
  await off.waitForSelector(".w-gate", { timeout: 20_000 });
  await startWithSound(off);
  check("offline file plays music", true);
  const offStories = await storyCount(off);
  check("offline file shows the full wrapped", offStories >= 10, `${offStories} stories`);
  // Headlines split into letters for the animation; the full text is in aria-label.
  const ruTitle = await off.locator('[aria-label="Год, когда код писал себя сам"]').count();
  const ruLabel = (await off.locator("body").innerText()).toLowerCase().includes("сессии");
  check("Russian text and locale render", ruTitle > 0 && ruLabel);
  await off.keyboard.press("ArrowRight");
  check("keys move between stories offline", await waitActive(off, 1));
  check("offline file makes no network requests", requests.length === 0, requests.slice(0, 3).join(", "));
  check("no page errors (offline)", offErrors.length === 0, offErrors.join(" | "));
  await offline.close();
} catch (error) {
  check("e2e run", false, error instanceof Error ? error.message : String(error));
} finally {
  await browser.close();
  server.kill();
  rmSync(tmp, { recursive: true, force: true });
}

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exit(failed.length > 0 ? 1 : 0);
