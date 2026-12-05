import { describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020";
import { convertInput } from "./wrappedInput";

// schema.json, the examples and the JSON in agents.md must agree with the
// converter: what the schema accepts renders, what agents copy works.

const pub = `${import.meta.dir}/../site/public`;
const schema = await Bun.file(`${pub}/schema.json`).json();
const ajv = new Ajv2020({ allErrors: true, strict: false });
const validate = ajv.compile(schema);
const NOW = new Date("2026-12-05T12:00:00Z");

const docJson = async () => {
  const md = await Bun.file(`${pub}/agents.md`).text();
  return [...md.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1] as string) as unknown);
};

describe("schema.json", () => {
  test("the examples are valid and convert without warnings", async () => {
    for (const name of ["chatgpt-partial", "full"]) {
      const input = await Bun.file(`${pub}/examples/${name}.json`).json();
      expect(validate(input), `${name}: ${ajv.errorsText(validate.errors)}`).toBe(true);
      const result = convertInput(input, NOW);
      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual([]);
    }
  });

  test("the JSON examples in agents.md that are wrapped input are valid", async () => {
    const blocks = (await docJson()).filter((block) => typeof block === "object" && block !== null && "aiw" in block);
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(validate(block), ajv.errorsText(validate.errors)).toBe(true);
      expect(convertInput(block, NOW).payload).not.toBeNull();
    }
  });

  test("rejects wrong types and unknown slide ids", () => {
    expect(validate({ usage: { tokens: -1 } })).toBe(false);
    expect(validate({ activity: { monthly: [{ month: "2026-13" }] } })).toBe(false);
    expect(validate({ slides: { nope: "x" } })).toBe(false);
    expect(validate({ aiw: 2 })).toBe(false);
  });

  test("OpenAPI spec is valid JSON with the share paths", async () => {
    const spec = await Bun.file(`${pub}/openapi.json`).json();
    expect(Object.keys(spec.paths)).toEqual(["/api/share", "/api/share/{id}"]);
    expect(spec.paths["/api/share/{id}"].delete).toBeDefined();
  });
});
