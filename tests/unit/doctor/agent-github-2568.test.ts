import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  agentGithubAccount,
  githubAccountCheck,
} from "../../../src/doctor/doctor-agent-github.js";

const TOKEN = "fake-gh-token-doctor-2568-dddddddddddd";
const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function fakeGh() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-gh-doc-2568-"));
  tmps.push(dir);
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, "gh"),
    `#!/bin/sh\n[ "$GH_TOKEN" = "${TOKEN}" ] && { echo machine-account; exit 0; }\nexit 1\n`,
    { mode: 0o755 },
  );
  const file = path.join(dir, "token");
  fs.writeFileSync(file, `${TOKEN}\n`, { mode: 0o600 });
  return { env: { PATH: `${bin}:/usr/bin:/bin` }, file };
}

describe("issue 2568: the doctor's GitHub account row", () => {
  it("names the account on 200", async () => {
    const g = fakeGh();
    const a = await agentGithubAccount({ source: `file:${g.file}`, env: g.env });
    expect(a).toEqual({ code: "account", login: "machine-account" });
    expect(githubAccountCheck(a)).toMatchObject({
      id: "agents-github",
      status: "ok",
      code: "account",
    });
  });

  it("warns on 401, with the settings link", async () => {
    const g = fakeGh();
    fs.writeFileSync(g.file, "fake-wrong-token\n", { mode: 0o600 });
    const a = await agentGithubAccount({ source: `file:${g.file}`, env: g.env });
    expect(a.code).toBe("unauthorized");
    expect(githubAccountCheck(a)).toMatchObject({
      status: "warn",
      code: "unauthorized",
      settings: "/settings?q=github",
    });
  });

  it("warns when the source cannot be read", async () => {
    const g = fakeGh();
    const a = await agentGithubAccount({
      source: "file:/nonexistent/gh-2568",
      env: g.env,
    });
    expect(a.code).toBe("unreadable");
    expect(githubAccountCheck(a)).toMatchObject({
      status: "warn",
      settings: "/settings?q=github",
    });
  });

  it("with no source it says agents act as the person's own account, and runs nothing", async () => {
    const g = fakeGh();
    const a = await agentGithubAccount({
      source: undefined,
      env: { ...g.env, GH_TOKEN: TOKEN },
    });
    expect(a).toEqual({ code: "own" });
    expect(githubAccountCheck(a)).toMatchObject({
      status: "ok",
      code: "own",
    });
  });
});
