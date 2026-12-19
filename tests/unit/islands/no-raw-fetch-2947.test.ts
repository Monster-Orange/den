import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const ROOT = path.resolve(__dirname, "../../..");

const check = (...dirs: string[]) =>
  spawnSync(
    "node",
    [path.join(ROOT, "scripts/check-no-raw-fetch.mjs"), ...dirs],
    {
      timeout: 90_000,
      killSignal: "SIGKILL",
      cwd: ROOT,
      encoding: "utf8",
    },
  );

describe("2947: pages fetch through the one client, never on their own", () => {
  it("finds a planted raw fetch and an XMLHttpRequest, and names the file and line", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "raw-fetch-"));
    fs.writeFileSync(
      path.join(dir, "bad.tsx"),
      'export const a = () => fetch("/api/settings");\n',
    );
    fs.writeFileSync(
      path.join(dir, "bad2.ts"),
      "const x = new XMLHttpRequest();\n",
    );
    const out = check(dir);
    expect(out.status).not.toBe(0);
    expect(out.stderr).toContain("bad.tsx:1");
    expect(out.stderr).toContain("bad2.ts:1");
  });

  it("passes code that reads and saves only through the helper it is given", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "raw-fetch-ok-"));
    fs.writeFileSync(
      path.join(dir, "ok.tsx"),
      "export const a = (get: () => Promise<unknown>) => get();\n",
    );
    expect(check(dir).status).toBe(0);
  });

  it("the islands and the den-ui React code have none today", () => {
    const out = check("src/ui/islands", "packages/den-ui/src/react");
    expect(out.stderr).toBe("");
    expect(out.status).toBe(0);
  });
});
