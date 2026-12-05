import { expect, test } from "bun:test";
import { join } from "node:path";
import { maskSecrets } from "./promptExport";
import { promptText } from "./promptWords";

test("secrets and long opaque strings are masked", () => {
  const text = "use sk-ant-api03-AbCdEfGhIjKlMnOpQrStUv and ghp_abcdefghijklmnopqrstuvwxyz123456 and AKIAABCDEFGHIJKLMNOP, token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop";
  const masked = maskSecrets(text);
  expect(masked).not.toMatch(/sk-ant|ghp_|AKIA|eyJ/);
  expect(maskSecrets("a".repeat(45))).toBe("[hidden]");
  expect(maskSecrets("fix the login bug in auth.ts")).toBe("fix the login bug in auth.ts");
});

test("only the typed part of a prompt is kept", () => {
  expect(promptText("<system-reminder>be nice</system-reminder> fix it")).toBe("fix it");
  expect(promptText("Caveat: the messages below")).toBe("");
});

test("the prompts command refuses to run without consent", () => {
  const run = Bun.spawnSync(["bun", join(import.meta.dir, "../../bin/cli.ts"), "prompts"], { stderr: "pipe", stdout: "pipe" });
  expect(run.exitCode).toBe(2);
  expect(run.stdout.toString()).toBe("");
  expect(run.stderr.toString()).toContain("--consent");
});
