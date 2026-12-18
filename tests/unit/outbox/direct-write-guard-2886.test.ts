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
const sources = files(path.resolve("src")).map((f) => ({ f: rel(f), text: fs.readFileSync(f, "utf-8") }));
const outsideOutbox = sources.filter((s) => !s.f.startsWith("src/outbox/"));

const ENGINE = new Set(["src/agents/input-cli.ts", "src/agents/typed-box-cli.ts"]);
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
      .filter((s) => /\b(?:c|client|conn)\.write\(\s*[\w.]+\s*,\s*(?:Buffer|chunk|data|bytes)/.test(s.text))
      .map((s) => s.f);
    expect(hits).toEqual([]);
  });

  it("no sender outside the outbox calls the raw first-instruction typing", () => {
    const hits = outsideOutbox
      .filter((s) => !ENGINE.has(s.f))
      .filter((s) => s.text.replace(/(?:typeof|type) sendFirstInstruction/g, "").replace(/import type[^;]*;/g, "").match(/\bsendFirstInstruction\b/))
      .map((s) => s.f);
    expect(hits).toEqual([]);
  });

  it("only the outbox imports the raw typeIntoAgent from the input module", () => {
    const hits = outsideOutbox
      .filter((s) => /import\s*\{[^}]*\btypeIntoAgent\b[^}]*\}\s*from\s*"[^"]*input-cli(?:\.js)?"/.test(s.text))
      .map((s) => s.f);
    expect(hits).toEqual([]);
  });

  it("the typing engine's own exports are re-exported to no one but the outbox", () => {
    const hits = outsideOutbox
      .filter((s) => /export\s*\{[^}]*\b(?:sendFirstInstruction|typeIntoAgent)\b[^}]*\}\s*from\s*"[^"]*input-cli/.test(s.text))
      .map((s) => s.f);
    expect(hits).toEqual([]);
  });
});
