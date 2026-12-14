import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { agentGithubAccount } from "../../../src/doctor/doctor-agent-github.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

async function code(section: string, line: string): Promise<string> {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "den-gh-doc-2568-"));
  dirs.push(home);
  const bin = path.join(home, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "gh"), "#!/bin/sh\necho octo\n", {
    mode: 0o755,
  });
  fs.writeFileSync(
    path.join(home, ".gitconfig"),
    `[http "${section}"]\n\t${line}\n`,
  );
  const r = await agentGithubAccount({
    source: "env:GH_2568",
    env: {
      PATH: `${bin}:/usr/bin:/bin`,
      HOME: home,
      GIT_CONFIG_NOSYSTEM: "1",
      GH_2568: "fake-gh-token-2568-doctor",
    },
  });
  return r.code;
}

describe("issue 2568 part 3: git config that beats the agents' token", () => {
  it.each([
    "https://github.com/acme",
    "https://GitHub.com/acme/repo.git",
    "https://me@github.com/",
    "https://me@GitHub.com/acme",
  ])("a header for %s is named", async (section) => {
    expect(await code(section, "extraheader = X-Probe: 1")).toBe("header");
  });

  it.each(["https://github.com/acme", "https://me@GitHub.com/"])(
    "redirects turned on for %s are named",
    async (section) => {
      expect(await code(section, "followRedirects = true")).toBe("redirect");
    },
  );

  it.each([
    ["https://github.com/acme", "followRedirects = false"],
    ["https://example.org/acme", "followRedirects = true"],
    ["https://example.org/acme", "extraheader = X-Probe: 1"],
  ])("%s with %s is left alone", async (section, line) => {
    expect(await code(section, line)).toBe("account");
  });
});
