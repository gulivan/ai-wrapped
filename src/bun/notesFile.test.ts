import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readNotesFile } from "./headless";

test("a notes file can carry a portrait and other recap parts", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aiw-notes-"));
  try {
    const file = join(dir, "notes.json");
    writeFileSync(
      file,
      JSON.stringify({
        author: "Claude Code",
        portrait: { name: "The Patient Architect", mood: "calm", traits: [{ name: "Precision", score: 86 }] },
        topics: [{ name: "Refactoring" }],
        stories: { portrait: "Precise, curious, unhurried." },
      }),
    );
    const { notes, recap } = await readNotesFile(file, undefined);
    expect(notes?.stories.portrait?.note).toBe("Precise, curious, unhurried.");
    expect(recap?.portrait).toEqual({ name: "The Patient Architect", mood: "calm", traits: [{ name: "Precision", score: 86 }] });
    expect(recap?.topics).toEqual([{ name: "Refactoring" }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
