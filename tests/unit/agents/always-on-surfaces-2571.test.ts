import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";
import {
  checkSettingChange,
  runSettingChange,
} from "../../../src/ui/cli/setting-change.js";
import {
  handleKeepRunningRoutes,
  KEEP_OFFER_FILE,
  noteKeepRunningOffer,
} from "../../../src/ui/server/keep-running-routes.js";
import {
  keepRunningAct,
  keepRunningShell,
} from "../../../src/settings/ui/settings-kit-keep.js";
import { applyKeepRunning } from "../../../src/settings/ui/settings-ui-access.js";
import {
  GH_TOKEN_UNREACHABLE,
  PROVIDER_TOKEN_UNREACHABLE,
  type AlwaysOnGap,
} from "../../../src/shared/agents/always-on-check.js";

jest.mock("os", () => {
  const real = jest.requireActual<typeof import("os")>("os");
  return { ...real, homedir: jest.fn(real.homedir) };
});

const GAPS: AlwaysOnGap[] = [
  { code: PROVIDER_TOKEN_UNREACHABLE, what: "doppler", fix: "fix-a" },
  { code: GH_TOKEN_UNREACHABLE, what: "gh", fix: "fix-b" },
];
const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});
const tmp = () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), "den-surfaces-"));
  tmps.push(t);
  return t;
};

const change = (dir: string) => ({
  userFile: path.join(dir, "config", "local", "user.yml"),
  backupDir: path.join(dir, "b"),
  denConfig: () => ({}) as never,
  audit: () => undefined,
  now: () => "2026-12-12T20:00:00.000Z",
});
const ask = (key: string, value: unknown) => ({
  key,
  value,
  reason: "always-on",
});

describe("secrets.doppler.token through a setting change", () => {
  it("takes a reference and refuses a raw token", () => {
    const d = change(tmp()) as never;
    expect(
      checkSettingChange(d, ask("secrets.doppler.token", "file:/t/x")),
    ).toMatchObject({ ok: true });
    expect(
      checkSettingChange(d, ask("secrets.doppler.token", "dp.st.raw-value")),
    ).toMatchObject({ ok: false });
  });

  it("does not block another secrets key once it is set", () => {
    const dir = tmp();
    const d = change(dir);
    fs.mkdirSync(path.dirname(d.userFile), { recursive: true });
    fs.writeFileSync(
      d.userFile,
      "secrets:\n  provider: doppler\n  doppler:\n    token: file:/t/x\n",
    );
    expect(
      runSettingChange(d as never, ask("secrets.doppler.project", "acme")),
    ).toMatchObject({ ok: true });
  });
});

describe("the bell's Apply offer", () => {
  const offer = (stateDir: string, gaps?: () => AlwaysOnGap[]) => {
    const added: unknown[] = [];
    const said = noteKeepRunningOffer(
      {
        add: (n) => {
          added.push(n);
          return null;
        },
      },
      stateDir,
      {
        installed: () => "login",
        keep: () => undefined,
        ...(gaps ? { gaps } : {}),
      },
    );
    return { said, added: added.length };
  };

  it("is not made while a token is unreachable, and comes once it is fixed", () => {
    const state = tmp();
    expect(offer(state, () => GAPS)).toEqual({ said: false, added: 0 });
    expect(fs.existsSync(path.join(state, KEEP_OFFER_FILE))).toBe(false);
    expect(offer(state, () => [])).toEqual({ said: true, added: 1 });
  });

  it("checks this machine itself when nothing is passed", () => {
    const home = (entry: string) => {
      const h = tmp();
      fs.mkdirSync(path.join(h, ".config", "gh"), { recursive: true });
      fs.writeFileSync(
        path.join(h, ".config", "gh", "hosts.yml"),
        `github.com:\n    ${entry}\n`,
      );
      return h;
    };
    const homedir = jest.mocked(os.homedir);
    const real = homedir.getMockImplementation()!;
    try {
      homedir.mockImplementation(() => home("user: someone"));
      expect(offer(tmp())).toEqual({ said: false, added: 0 });
      homedir.mockImplementation(() => home("oauth_token: fake"));
      expect(offer(tmp())).toEqual({ said: true, added: 1 });
    } finally {
      homedir.mockImplementation(real);
    }
  });
});

async function post(on: boolean, installed: "login" | "always" | null) {
  const server = http.createServer((req, res) => {
    handleKeepRunningRoutes(req, res, "/api/keep-running-after-logout", {
      isAgent: () => false,
      platform: () => "darwin",
      installed: () => installed,
      sudoReady: () => true,
      save: () => undefined,
      install: async () => 0,
      gaps: () => GAPS,
      cli: "acme",
      readBody: (r) =>
        new Promise((done) => {
          let b = "";
          r.on("data", (c) => (b += String(c)));
          r.on("end", () => done(b));
        }),
      sendJson: (r, body, status = 200) => {
        r.writeHead(status, { "content-type": "application/json" });
        r.end(JSON.stringify(body));
      },
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const port = (server.address() as AddressInfo).port;
  const r = await fetch(
    `http://127.0.0.1:${port}/api/keep-running-after-logout`,
    { method: "POST", body: JSON.stringify({ on }) },
  );
  const body = (await r.json()) as { gaps?: { code: string; what: string }[] };
  await new Promise<void>((done) => server.close(() => done()));
  return body.gaps?.map((g) => g.code);
}

describe("turning it on in Settings", () => {
  const both = [PROVIDER_TOKEN_UNREACHABLE, GH_TOKEN_UNREACHABLE];

  it.each([null, "login", "always"] as const)(
    "answers with the gap codes (installed: %s)",
    async (installed) => {
      expect(await post(true, installed)).toEqual(both);
    },
  );

  it("says nothing about gaps when turning it off", async () => {
    expect(await post(false, "always")).toBeUndefined();
  });

  it("shows each gap on the row", async () => {
    const data: Record<string, unknown> = {
      keep_running_after_logout: false,
      service_mode: "login",
    };
    const ctx = {
      data,
      shell: {
        t: (k: string) => k,
        api: () =>
          Promise.resolve({
            ok: true,
            applied: false,
            mode: "always",
            gaps: GAPS.map(({ code, what }) => ({ code, what })),
          }),
        busyAction: (_k: string, run: (h: object) => unknown) => run({}),
        configInvalid: () => false,
      },
    };
    const row = { id: "agents.keep_running", label: "l", description: "d" };
    await keepRunningAct("agents.keep_running|on", ctx, undefined, true);
    const shown = JSON.stringify(await keepRunningShell(ctx, row));
    expect(shown).toContain("keep.gap.store");
    expect(shown).toContain("keep.gap.gh");
  });

  it("keeps the gap codes once Den is back from applying it", async () => {
    const gaps = GAPS.map(({ code, what }) => ({ code, what }));
    const r = await applyKeepRunning(true, {
      post: async () => ({ ok: true, applied: true, mode: "always", gaps }),
      askSudo: async () => true,
      waitBack: async () => undefined,
    });
    expect(r).toEqual({ state: "applied", mode: "always", gaps });
  });
});
