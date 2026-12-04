// Talks to the local server started by `ai-wrapped` (127.0.0.1). The opened
// link carries a one-time key; it's kept for this tab and removed from the URL.
import type { SharePayload } from "@shared/shareData";

const KEY_STORAGE = "aiw-local-key";

const readKey = (): string => {
  const url = new URL(window.location.href);
  const fromUrl = url.searchParams.get("key");
  if (fromUrl) {
    sessionStorage.setItem(KEY_STORAGE, fromUrl);
    url.searchParams.delete("key");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    return fromUrl;
  }
  return sessionStorage.getItem(KEY_STORAGE) ?? "";
};

const key = readKey();

const request = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  const response = await fetch(path, { ...init, headers: { ...init.headers, "x-aiw-key": key } });
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (response.status === 403) throw new Error("This link has expired. Run ai-wrapped again to open a fresh one.");
  if (!response.ok && !("url" in (body as object))) throw new Error(body.error ?? "Something went wrong.");
  return body;
};

export const fetchPayload = async (range: string): Promise<SharePayload> =>
  (await request<{ payload: SharePayload }>(`/api/payload?range=${encodeURIComponent(range)}`)).payload;

export const rescan = () => request<{ ok: boolean }>("/api/rescan", { method: "POST" });

export const createShareLink = (payload: string, image?: string) =>
  request<{ url: string } | { error: string }>("/api/share", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ payload, image }),
  });
