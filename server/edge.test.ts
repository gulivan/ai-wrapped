import { expect, test } from "bun:test";
import { isEdgeAddress, requestOrigin } from "./edge";

const req = (headers: Record<string, string>) => new Request("http://x/", { headers });

test("Cloudflare edge addresses, IPv4 and IPv6", () => {
  expect(isEdgeAddress("188.114.97.3")).toBe(true);
  expect(isEdgeAddress("104.16.0.1")).toBe(true);
  expect(isEdgeAddress("::ffff:172.64.1.1")).toBe(true);
  expect(isEdgeAddress("2606:4700:10::6816:1")).toBe(true);
  expect(isEdgeAddress("188.68.51.106")).toBe(false);
  expect(isEdgeAddress("8.8.8.8")).toBe(false);
  expect(isEdgeAddress("2001:db8::1")).toBe(false);
  expect(isEdgeAddress("not-an-ip")).toBe(false);
  expect(isEdgeAddress("999.1.1.1")).toBe(false);
});

test("through Cloudflare: trusts cf-connecting-ip", () => {
  expect(requestOrigin(req({ "x-forwarded-for": "162.158.1.2", "cf-connecting-ip": "5.6.7.8" }), "10.0.0.2")).toEqual({ direct: false, client: "5.6.7.8" });
});

test("direct to the server: blocked, and a forged cf-connecting-ip is ignored", () => {
  expect(requestOrigin(req({ "x-forwarded-for": "8.8.8.8", "cf-connecting-ip": "1.2.3.4" }), "10.0.0.2")).toEqual({ direct: true, client: "8.8.8.8" });
  // A forged X-Forwarded-For with a Cloudflare address first doesn't help: the last hop counts.
  expect(requestOrigin(req({ "x-forwarded-for": "162.158.1.2, 8.8.8.8" }), "10.0.0.2").direct).toBe(true);
});

test("inside the host (health checks): allowed", () => {
  expect(requestOrigin(req({}), "127.0.0.1")).toEqual({ direct: false, client: "127.0.0.1" });
});
