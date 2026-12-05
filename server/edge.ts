// Requests must come through Cloudflare. The origin server is reachable by IP
// too; without this, anyone who finds it skips Cloudflare's protection and can
// forge `cf-connecting-ip` to dodge the share rate limit.
//
// Coolify's Traefik doesn't trust incoming forwarding headers, so the last
// X-Forwarded-For entry is the address that actually connected: a Cloudflare
// edge for real traffic. Requests without the header come from inside the
// host (health checks) and are allowed.
//
// Ranges: https://www.cloudflare.com/ips (checked 2026-12-05). Extra ranges
// can be added with TRUSTED_EDGE_RANGES (comma-separated CIDRs).

const CLOUDFLARE_RANGES = [
  "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18",
  "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20", "197.234.240.0/22", "198.41.128.0/17",
  "162.158.0.0/15", "104.16.0.0/13", "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
  "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32", "2405:8100::/32",
  "2a06:98c0::/29", "2c0f:f248::/32",
];

/** An address as a big integer and its bit width, or null. */
const parse = (address: string): { value: bigint; bits: 32 | 128 } | null => {
  const ip = address.trim().replace(/^\[|\]$/g, "").replace(/^::ffff:(?=\d+\.)/i, "");
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts.some((part) => part > 255)) return null;
    return { value: parts.reduce((acc, part) => (acc << 8n) + BigInt(part), 0n), bits: 32 };
  }
  if (!ip.includes(":") || !/^[0-9a-f:]+$/i.test(ip)) return null;
  const [head, tail = ""] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  if (!ip.includes("::") && left.length !== 8) return null;
  const groups = [...left, ...new Array(8 - left.length - right.length).fill("0"), ...right];
  if (groups.length !== 8 || groups.some((group) => group.length > 4)) return null;
  return { value: groups.reduce((acc, group) => (acc << 16n) + BigInt(parseInt(group || "0", 16)), 0n), bits: 128 };
};

type Range = { base: bigint; mask: bigint; bits: 32 | 128 };

const toRange = (cidr: string): Range | null => {
  const [address, prefixText] = cidr.trim().split("/");
  const parsed = address ? parse(address) : null;
  const prefix = Number(prefixText);
  if (!parsed || !Number.isInteger(prefix) || prefix < 0 || prefix > parsed.bits) return null;
  const all = (1n << BigInt(parsed.bits)) - 1n;
  const mask = all ^ ((1n << BigInt(parsed.bits - prefix)) - 1n);
  return { base: parsed.value & mask, mask, bits: parsed.bits };
};

const RANGES = [...CLOUDFLARE_RANGES, ...(Bun.env.TRUSTED_EDGE_RANGES ?? "").split(",").filter(Boolean)]
  .map(toRange)
  .filter((range): range is Range => range !== null);

export const isEdgeAddress = (address: string): boolean => {
  const ip = parse(address);
  return Boolean(ip && RANGES.some((range) => range.bits === ip.bits && (ip.value & range.mask) === range.base));
};

/**
 * Where a request came from. `direct` means it reached the server without
 * going through Cloudflare (blocked by the caller). `client` is the visitor's
 * address for rate limiting.
 */
export const requestOrigin = (req: Request, peer: string | undefined): { direct: boolean; client: string } => {
  const forwarded = req.headers.get("x-forwarded-for");
  if (!forwarded) return { direct: false, client: peer ?? "unknown" }; // inside the host (health checks)
  const hops = forwarded.split(",").map((hop) => hop.trim()).filter(Boolean);
  const edge = hops.at(-1) ?? "";
  if (!isEdgeAddress(edge)) return { direct: true, client: edge || "unknown" };
  return { direct: false, client: req.headers.get("cf-connecting-ip")?.trim() || edge };
};
