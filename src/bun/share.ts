import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** Where short share links are created. Override for local testing. */
export const SHARE_ORIGIN = (Bun.env.AI_WRAPPED_SHARE_ORIGIN ?? "https://ai-wrapped.com").replace(/\/+$/, "");

const SHARE_TIMEOUT_MS = 8_000;
const MAX_PAYLOAD_CHARS = 400_000;
const MAX_IMAGE_BASE64_CHARS = 3_000_000;

/**
 * Upload a compressed share payload (and optional preview image) to the share
 * server and return the short link. Callers fall back to a hash link on error.
 */
export const createShareLink = async (
  payload: string,
  imageJpegBase64?: string,
): Promise<{ url: string } | { error: string }> => {
  if (typeof payload !== "string" || payload.length === 0 || payload.length > MAX_PAYLOAD_CHARS) {
    return { error: "Share data is too large." };
  }
  const image =
    typeof imageJpegBase64 === "string" && imageJpegBase64.length <= MAX_IMAGE_BASE64_CHARS ? imageJpegBase64 : undefined;

  try {
    const response = await fetch(`${SHARE_ORIGIN}/api/share`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ payload, image }),
      signal: AbortSignal.timeout(SHARE_TIMEOUT_MS),
    });
    if (!response.ok) {
      return { error: `Share server responded with ${response.status}.` };
    }
    const body = (await response.json()) as { url?: unknown };
    if (typeof body.url !== "string") return { error: "Share server returned no link." };
    const url = new URL(body.url);
    if (url.origin !== new URL(SHARE_ORIGIN).origin) return { error: "Share server returned an unexpected link." };
    return { url: url.href };
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "timed out" : "is unreachable";
    return { error: `Share server ${reason}.` };
  }
};

const downloadsPath = async (prefix: string, ext: string): Promise<string> => {
  const dir = join(homedir(), "Downloads");
  await mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);
  for (let i = 0; i < 500; i += 1) {
    const candidate = join(dir, `${prefix}-${stamp}${i === 0 ? "" : `-${i + 1}`}.${ext}`);
    if (!existsSync(candidate)) return candidate;
  }
  throw new Error("Could not pick a file name in Downloads.");
};

export const saveShareImage = async (pngBase64: string): Promise<{ path: string }> => {
  if (typeof pngBase64 !== "string" || pngBase64.length === 0 || pngBase64.length > MAX_IMAGE_BASE64_CHARS * 2) {
    throw new Error("Image is empty or too large.");
  }
  const bytes = Buffer.from(pngBase64, "base64");
  // PNG signature check so we never write arbitrary data.
  if (bytes.length < 8 || bytes.readUInt32BE(0) !== 0x89504e47) {
    throw new Error("Image is not a PNG.");
  }
  const path = await downloadsPath("ai-wrapped", "png");
  await Bun.write(path, bytes);
  return { path };
};
