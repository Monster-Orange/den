import { describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as path from "node:path";

const files = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return files(p);
    return /\.(ts|mjs|js)$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : [];
  });

const rel = (f: string): string => path.relative(process.cwd(), f);
const sources = files(path.resolve("src")).map((f) => ({
  f: rel(f),
  text: fs.readFileSync(f, "utf-8"),
}));
const outsideOutbox = sources.filter((s) => !s.f.startsWith("src/outbox/"));

const namedFrom = (text: string, module: string, kind = "import"): string[] =>
  [
    ...text.matchAll(
      new RegExp(
        `${kind}\\s*\\{([^}]*)\\}\\s*from\\s*["'][^"']*${module}[^"']*["']`,
        "g",
      ),
    ),
  ].flatMap((m) =>
    m[1].split(",").map((n) =>
      n
        .trim()
        .replace(/^type\s+/, "")
        .replace(/\s+as\s+\w+$/, ""),
    ),
  );

const valueUses = (text: string, name: string): number =>
  text
    .split(`type ${name}`)
    .join("")
    .split(`typeof ${name}`)
    .join("")
    .split(name).length - 1;

const WRITES_BYTES = new RegExp(
  [
    "\\b\\w+\\.write\\(",
    "\\s*[\\w.]+\\s*,\\s*",
    "(?:Buffer|chunk|data|bytes)",
  ].join(""),
);

const ENGINE = new Set([
  "src/agents/input-cli.ts",
  "src/agents/typed-box-cli.ts",
]);
const PERSON_KEYS = new Set([
  "src/sessions/session-routes.ts",
  "src/sessions/sessions-command.ts",
  "src/sessions/den-pty.ts",
  "src/sessions/host.ts",
  "src/sessions/client.ts",
]);

describe("nothing writes into an agent's terminal except through the outbox (issue 2886)", () => {
  it("only the typing engine and a person's live keystrokes write bytes to a session", () => {
    const hits = outsideOutbox
      .filter((s) => !ENGINE.has(s.f) && !PERSON_KEYS.has(s.f))
      .filter((s) => WRITES_BYTES.test(s.text))
      .map((s) => s.f);
    expect(hits).toEqual([]);
  });

  it("2886 first-instruction typing: engine only", () => {
    const hits = outsideOutbox
      .filter((s) => !ENGINE.has(s.f))
      .filter((s) => valueUses(s.text, "sendFirstInstruction") > 0)
      .map((s) => s.f);
    expect(hits).toEqual([]);
  });

  it("only the outbox imports the raw typeIntoAgent from the input module", () => {
    const hits = outsideOutbox
      .filter((s) => namedFrom(s.text, "input-cli").includes("typeIntoAgent"))
      .map((s) => s.f);
    expect(hits).toEqual([]);
  });

  it("the typing engine's own exports are re-exported to no one but the outbox", () => {
    const hits = outsideOutbox
      .filter((s) =>
        namedFrom(s.text, "input-cli", "export").some((n) =>
          /^(?:sendFirstInstruction|typeIntoAgent)$/.test(n),
        ),
      )
      .map((s) => s.f);
    expect(hits).toEqual([]);
  });
});
