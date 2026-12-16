import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { cmdService } from "../../../src/projects/service-command.js";
import { whereRows } from "../../../src/doctor/doctor-where.js";
import {
  alwaysOnGaps,
  GH_TOKEN_UNREACHABLE,
  PROVIDER_TOKEN_UNREACHABLE,
} from "../../../src/shared/agents/always-on-check.js";
import { DopplerProvider } from "../../../src/secrets/stores/doppler.js";
import type { DenConfig } from "../../../src/shared/den-config.js";
import type { ServiceJob } from "../../../src/doctor/doctor-where.js";
import type { SecretsConfig } from "../../../src/secrets/stores/index.js";

const SECRET = "fake-doppler-token-0123456789";
const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function home(files: Record<string, string> = {}) {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), "den-alwayson-"));
  tmps.push(h);
  for (const [rel, body] of Object.entries(files)) {
    const f = path.join(h, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, body, { mode: 0o600 });
  }
  return h;
}

const KEYRING_CLI = {
  ".doppler/.doppler.yaml": "scoped:\n  /:\n    token: secret-0000-fake\n",
};
const GH_KEYRING = {
  ".config/gh/hosts.yml": "github.com:\n    user: someone\n",
};
const GH_FILE = {
  ".config/gh/hosts.yml":
    "github.com:\n    user: someone\n    oauth_token: fake-gh-token\n",
};
const doppler = (token?: string): SecretsConfig => ({
  provider: "doppler",
  doppler: token ? { token } : {},
});

const gaps = (secrets: SecretsConfig, h: string, env: NodeJS.ProcessEnv = {}) =>
  alwaysOnGaps({ secrets, home: h, env, root: "/src/acme-dev" });

const codes = (g: { code: string; what: string }[]) =>
  g.map((x) => [x.code, x.what]);

describe("alwaysOnGaps", () => {
  it("names a CLI token kept in the keychain", () => {
    expect(codes(gaps(doppler(), home(KEYRING_CLI)))).toEqual([
      [PROVIDER_TOKEN_UNREACHABLE, "doppler"],
    ]);
  });

  it("is satisfied by a file: token source", () => {
    const h = home({ ...KEYRING_CLI, "t/token": SECRET });
    expect(gaps(doppler("file:~/t/token"), h)).toEqual([]);
  });

  it("counts env: only when the service's own environment has the variable", () => {
    const h = home(KEYRING_CLI);
    expect(gaps(doppler("env:DT"), h, { DT: SECRET })).toEqual([]);
    expect(codes(gaps(doppler("env:DT"), h))).toEqual([
      [PROVIDER_TOKEN_UNREACHABLE, "doppler"],
    ]);
  });

  it("names a keychain: 1Password token source", () => {
    const g = gaps(
      { provider: "1password", onepassword: { token: "keychain:x" } },
      home(),
    );
    expect(codes(g)).toEqual([[PROVIDER_TOKEN_UNREACHABLE, "1password"]]);
  });

  it("names gh separately, and not when gh keeps its token in a file", () => {
    expect(
      codes(gaps(doppler(), home({ ...KEYRING_CLI, ...GH_KEYRING }))),
    ).toEqual([
      [PROVIDER_TOKEN_UNREACHABLE, "doppler"],
      [GH_TOKEN_UNREACHABLE, "gh"],
    ]);
    const h = home({ "t/token": SECRET, ...GH_FILE });
    expect(gaps(doppler("file:~/t/token"), h)).toEqual([]);
  });

  it("asks nothing of an install with no store chosen, and never repeats a token", () => {
    expect(gaps({}, home(KEYRING_CLI))).toEqual([]);
    const h = home({ ...GH_KEYRING, "t/token": SECRET });
    expect(JSON.stringify(gaps(doppler("file:~/t/token"), h))).not.toContain(
      SECRET,
    );
  });
});

function install(
  h: string,
  secrets: SecretsConfig,
  job: ServiceJob | null = null,
  args: string[] = [],
) {
  const envs: Record<string, string>[] = [];
  const lines: string[] = [];
  const stateDir = home();
  const done = cmdService(["install", ...args], {
    platform: "darwin",
    run: (_c, _a, env) => {
      envs.push(env);
      return 1;
    },
    config: { environments: ["local"] } as DenConfig,
    distRoot: "/src/acme-dev",
    home: h,
    stateDir,
    secrets: () => secrets,
    keepRunning: () => undefined,
    job: () => job,
    jobPid: () => null,
    identify: async () => ({ kind: "free" }) as never,
    recordOwner: () => ({ state: "linked" }),
    log: (l) => lines.push(l),
  });
  return { done, envs, lines, mode: () => envs[0]?.DEN_SERVICE_MODE };
}

describe("service install", () => {
  it("keeps a new install in login when the store's token is unreachable, with the code", async () => {
    const r = install(home(KEYRING_CLI), doppler());
    await r.done;
    expect(r.mode()).toBe("login");
    expect(r.lines.join("\n")).toContain(PROVIDER_TOKEN_UNREACHABLE);
    expect(r.lines.join("\n")).toContain("secrets.doppler.token");
  });

  it("installs always for the same install once the token comes from a file", async () => {
    const h = home({ ...KEYRING_CLI, "t/token": SECRET });
    const r = install(h, doppler("file:~/t/token"));
    await r.done;
    expect(r.mode()).toBe("always");
    expect(r.lines.join("\n")).not.toContain(PROVIDER_TOKEN_UNREACHABLE);
  });

  it("never switches an install already in always, or one that asked for it", async () => {
    const already = install(home(KEYRING_CLI), doppler(), {
      state: "loaded",
      mode: "always",
      plist: "/x.plist",
      domain: "system",
    });
    await already.done;
    expect(already.mode()).toBe("always");
    expect(already.lines.join("\n")).toContain(PROVIDER_TOKEN_UNREACHABLE);
    const asked = install(home(KEYRING_CLI), doppler(), null, [
      "--mode",
      "always",
    ]);
    await asked.done;
    expect(asked.mode()).toBe("always");
  });
});

describe("doctor", () => {
  const rows = (mode: "always" | "login") =>
    whereRows({
      cli: "acme",
      platform: "darwin",
      server: async () => ({ launchd: "Background" }),
      host: async () => ({ launchd: "Background" }),
      service: () => ({
        state: "loaded",
        mode,
        plist: "/x.plist",
        domain: "system",
      }),
      alwaysGaps: () =>
        gaps(doppler(), home({ ...KEYRING_CLI, ...GH_KEYRING })),
    });

  it("warns with the same codes for an install in always, and only there", async () => {
    const found = (await rows("always")).filter((r) =>
      [PROVIDER_TOKEN_UNREACHABLE, GH_TOKEN_UNREACHABLE].includes(r.code ?? ""),
    );
    expect(found.map((r) => [r.code, r.status])).toEqual([
      [PROVIDER_TOKEN_UNREACHABLE, "warn"],
      [GH_TOKEN_UNREACHABLE, "warn"],
    ]);
    expect((await rows("login")).map((r) => r.code)).not.toContain(
      PROVIDER_TOKEN_UNREACHABLE,
    );
  });
});

describe("DopplerProvider with a token source", () => {
  it("passes the token in the environment and keeps the CLI off its own config", async () => {
    const h = home({ "t/token": SECRET });
    const out = path.join(h, "seen");
    const bin = path.join(h, "doppler");
    fs.writeFileSync(
      bin,
      `#!/bin/sh\necho "$DOPPLER_TOKEN|$*" > "${out}"\necho value\n`,
      { mode: 0o755 },
    );
    const p = new DopplerProvider({
      bin,
      token: `file:${path.join(h, "t", "token")}`,
      configDir: path.join(h, "cli"),
    });
    await p.get({ vault: "v", item: "i", field: "f" });
    const [token, argv] = fs.readFileSync(out, "utf-8").trim().split("|");
    expect(token).toBe(SECRET);
    expect(argv).toContain(`--config-dir ${path.join(h, "cli")}`);
    expect(argv).not.toContain(SECRET);
  });
});
