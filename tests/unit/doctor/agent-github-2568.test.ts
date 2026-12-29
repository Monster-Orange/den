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

function fakeGh(said = "gh: Bad credentials (HTTP 401)") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-gh-doc-2568-"));
  tmps.push(dir);
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, "gh"),
    `#!/bin/sh\n[ "$GH_TOKEN" = "${TOKEN}" ] && { echo machine-account; exit 0; }\necho "${said}" >&2\nexit 1\n`,
    { mode: 0o755 },
  );
  const file = path.join(dir, "token");
  fs.writeFileSync(file, `${TOKEN}\n`, { mode: 0o600 });
  return { env: { PATH: `${bin}:/usr/bin:/bin` }, file };
}

describe("issue 2568: the doctor's GitHub account row", () => {
  it("names the account on 200", async () => {
    const g = fakeGh();
    const a = await agentGithubAccount({
      source: `file:${g.file}`,
      env: g.env,
    });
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
    const a = await agentGithubAccount({
      source: `file:${g.file}`,
      env: g.env,
    });
    expect(a.code).toBe("unauthorized");
    expect(githubAccountCheck(a)).toMatchObject({
      status: "warn",
      code: "unauthorized",
      settings: "/settings#cli.github_token",
    });
  });

  it("gives a different reason for a file others can read", async () => {
    const g = fakeGh();
    fs.chmodSync(g.file, 0o644);
    const a = await agentGithubAccount({
      source: `file:${g.file}`,
      env: g.env,
    });
    const gone = await agentGithubAccount({
      source: `file:${g.file}.gone`,
      env: g.env,
    });
    expect([a.code, gone.code]).toEqual(["unreadable", "unreadable"]);
    expect(a.reason).toBeTruthy();
    expect(a.reason!.replace(g.file, "")).not.toBe(
      gone.reason!.replace(`${g.file}.gone`, ""),
    );
    expect(JSON.stringify(a)).not.toContain(TOKEN);
  });

  it("says it could not check when GitHub was not reached, not 401", async () => {
    const g = fakeGh("dial tcp: lookup api.github.com: no such host");
    fs.writeFileSync(g.file, "fake-wrong-token\n", { mode: 0o600 });
    const a = await agentGithubAccount({
      source: `file:${g.file}`,
      env: g.env,
    });
    expect(a.code).toBe("unchecked");
    expect(githubAccountCheck(a)).toMatchObject({
      status: "warn",
      code: "unchecked",
    });
  });

  it("warns when the source cannot be read", async () => {
    const g = fakeGh();
    const a = await agentGithubAccount({
      source: "file:/nonexistent/gh-2568",
      env: g.env,
    });
    expect(a.code).toBe("unreadable");
    expect(a.reason).toContain("/nonexistent/gh-2568");
    expect(githubAccountCheck(a).detail).toContain(a.reason!);
    expect(githubAccountCheck(a)).toMatchObject({
      status: "warn",
      settings: "/settings#cli.github_token",
    });
  });

  it("names a git rewrite of GitHub's https addresses to SSH", async () => {
    const g = fakeGh();
    const config = path.join(path.dirname(g.file), "gitconfig");
    fs.writeFileSync(
      config,
      '[url "git@github.com:"]\n\tinsteadOf = https://github.com/\n',
    );
    const a = await agentGithubAccount({
      source: `file:${g.file}`,
      env: { ...g.env, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1" },
    });
    expect(a.code).toBe("rewrite");
    expect(a.reason).toContain("url.git@github.com:.insteadof");
    expect(githubAccountCheck(a)).toMatchObject({
      status: "warn",
      settings: "/settings#cli.github_token",
    });
  });

  it("names a header of the person's that would beat the agents' token", async () => {
    const g = fakeGh();
    const config = path.join(path.dirname(g.file), "gitconfig");
    fs.writeFileSync(
      config,
      '[http "https://github.com/o/"]\n\textraheader = Authorization: Basic eDp5\n',
    );
    const a = await agentGithubAccount({
      source: `file:${g.file}`,
      env: { ...g.env, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1" },
    });
    expect(a.code).toBe("header");
    expect(a.reason).toBe("http.https://github.com/o/.extraheader");
    expect(githubAccountCheck(a)).toMatchObject({ status: "warn" });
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
