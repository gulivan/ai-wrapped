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
  options: { expiresInDays?: number } = {},
): Promise<{ url: string; deleteToken?: string; expiresAt?: string | null } | { error: string }> => {
  if (typeof payload !== "string" || payload.length === 0 || payload.length > MAX_PAYLOAD_CHARS) {
    return { error: "Share data is too large." };
  }
  const image =
    typeof imageJpegBase64 === "string" && imageJpegBase64.length <= MAX_IMAGE_BASE64_CHARS ? imageJpegBase64 : undefined;

  try {
    const response = await fetch(`${SHARE_ORIGIN}/api/share`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ payload, image, ...(options.expiresInDays ? { expiresInDays: options.expiresInDays } : {}) }),
      signal: AbortSignal.timeout(SHARE_TIMEOUT_MS),
    });
    if (!response.ok) {
      return { error: `Share server responded with ${response.status}.` };
    }
    const body = (await response.json()) as { url?: unknown; deleteToken?: unknown; expiresAt?: unknown };
    if (typeof body.url !== "string") return { error: "Share server returned no link." };
    const url = new URL(body.url);
    if (url.origin !== new URL(SHARE_ORIGIN).origin) return { error: "Share server returned an unexpected link." };
    return {
      url: url.href,
      ...(typeof body.deleteToken === "string" ? { deleteToken: body.deleteToken } : {}),
      ...(typeof body.expiresAt === "string" ? { expiresAt: body.expiresAt } : {}),
    };
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "timed out" : "is unreachable";
    return { error: `Share server ${reason}.` };
  }
};
