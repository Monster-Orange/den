import { describe, expect, it } from "@jest/globals";
import { maintainerOf, resolveRole } from "../../../src/updates/maintainer.js";
import {
  updateCheck,
  type UpdateCheckDeps,
} from "../../../src/updates/update-check.js";
import { roleDeps } from "../../../src/updates/distribution-pin.js";
import { product } from "../../../src/shared/product.js";
import { readServerAgentConfig } from "../../../src/shared/den-config.js";

const cfg = (maintainer?: unknown) => ({ maintainer }) as never;

describe("maintainerOf (den.yml names one login)", () => {
  it("reads a GitHub login, or nothing", () => {
    expect(maintainerOf("octocat")).toBe("octocat");
    expect(maintainerOf(undefined)).toBeNull();
    expect(maintainerOf(null)).toBeNull();
  });
  it("refuses a list, a path or a name with spaces", () => {
    for (const bad of [["a", "b"], "a b", "../x", 7, ""])
      expect(() => maintainerOf(bad)).toThrow(/maintainer/);
  });
});

describe("resolveRole", () => {
  it("the signed-in maintainer leads, case aside", () => {
    expect(resolveRole({ maintainer: "OctoCat", signedIn: "octocat" })).toEqual(
      { role: "lead", why: "maintainer" },
    );
  });
  it("everyone else follows", () => {
    expect(resolveRole({ maintainer: "octocat", signedIn: "hubot" })).toEqual({
      role: "follower",
      why: "other",
    });
    expect(resolveRole({ maintainer: "octocat", signedIn: null })).toEqual({
      role: "follower",
      why: "other",
    });
  });
  it("no maintainer: every Den follows, and the reason is none", () => {
    expect(resolveRole({ maintainer: null, signedIn: "octocat" })).toEqual({
      role: "follower",
      why: "none",
    });
  });
  it("an explicit follower override wins; a lead override doesn't make a lead", () => {
    expect(
      resolveRole({
        maintainer: "octocat",
        signedIn: "octocat",
        override: "follower",
      }),
    ).toEqual({ role: "follower", why: "override" });
    expect(
      resolveRole({
        maintainer: "octocat",
        signedIn: "hubot",
        override: "lead",
      }).role,
    ).toBe("follower");
  });
});

describe("readServerAgentConfig derives the role", () => {
  it("lead only for the signed-in maintainer", () => {
    const r = (who: string | null, user = {}) =>
      readServerAgentConfig(cfg("octocat"), undefined, user, who).role;
    expect(r("octocat")).toBe("lead");
    expect(r("hubot")).toBe("follower");
    expect(r(null)).toBe("follower");
    expect(r("octocat", { server_agent: { role: "follower" } })).toBe(
      "follower",
    );
  });
  it("no maintainer: follower", () => {
    expect(readServerAgentConfig(cfg(), undefined, {}, "octocat").role).toBe(
      "follower",
    );
  });
});

function den(role: "lead" | "follower", over: Partial<UpdateCheckDeps> = {}) {
  const pushed: string[] = [];
  const d = {
    running: () => "1.2.0",
    latest: async () => "1.2.0",
    pinned: () => "1.2.0",
    role: () => role,
    mode: () => "auto",
    cantUpdate: () => null,
    last: () => ({
      state: "good",
      from: "1.1.0",
      to: "1.2.0",
      at: "2026-12-09T10:00:00Z",
    }),
    idle: async () => true,
    update: async () => ({ ok: true }),
    ask: () => true,
    notice: () => undefined,
    pinCommit: async (v: string) => {
      pushed.push(v);
      return { did: "pushed", version: v, sha: "a".repeat(40) };
    },
    ...over,
  } as unknown as UpdateCheckDeps;
  return { check: updateCheck(d), pushed };
}

describe("two Dens on one distribution", () => {
  it("only the maintainer's Den pushes the pin", async () => {
    const maintainer = den("lead");
    const teammate = den("follower");
    await maintainer.check.tick();
    await teammate.check.tick();
    expect(maintainer.pushed).toEqual(["1.2.0"]);
    expect(teammate.pushed).toEqual([]);
  });
});

describe("no maintainer", () => {
  it("is said once, in plain words, and the Den follows", async () => {
    const said: string[] = [];
    const { check } = den("follower", {
      maintainerWhy: () => "none",
      noMaintainerNote: () => said.push("note"),
    });
    await check.tick();
    await check.tick();
    expect(said).toEqual(["note"]);
  });
  it("a maintained Den says nothing", async () => {
    const said: string[] = [];
    const { check } = den("follower", {
      maintainerWhy: () => "other",
      noMaintainerNote: () => said.push("note"),
    });
    await check.tick();
    expect(said).toEqual([]);
  });
});

describe("an upgraded Den with no maintainer", () => {
  it("gets exactly one bell notice that names the config file, and none on the next check", async () => {
    const added: Record<string, unknown>[] = [];
    const store = {
      add: (n: Record<string, unknown>) => void added.push(n),
      list: () => added as never[],
    };
    const deps = roleDeps(
      () => ({ role: "follower", roleWhy: "none" }),
      () => ({ store }) as never,
    );
    const { check } = den("follower", deps);
    await check.tick();
    await check.tick();
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      kind: "waiting",
      subject: "record:den-no-maintainer",
      msg: {
        key: "bell.m.noMaintainer",
        vars: { file: product().configFile },
      },
    });
  });
  it("a Den that has a maintainer gets none", async () => {
    const added: unknown[] = [];
    const deps = roleDeps(
      () => ({ role: "follower", roleWhy: "other" }),
      () =>
        ({
          store: { add: (n: unknown) => void added.push(n), list: () => [] },
        }) as never,
    );
    await den("follower", deps).check.tick();
    expect(added).toEqual([]);
  });
});

describe("the no-maintainer notice says what is true", () => {
  const noted = (remote: string | false, restarts = 1) => {
    const kept: { subject: string; read: boolean }[] = [];
    const store = {
      add: (n: { subject: string }) =>
        void kept.push({ subject: n.subject, read: false }),
      list: () => kept as never[],
    };
    const mk = () =>
      den("follower", {
        remotePin: async () => remote,
        latest: async () => "1.2.0",
        ...roleDeps(
          () => ({ role: "follower", roleWhy: "none" }),
          () => ({ store }) as never,
        ),
      }).check;
    return { kept, mk, restarts };
  };
  it("no origin: the Den follows npm, so it says nothing", async () => {
    const t = noted(false);
    await t.mk().tick();
    expect(t.kept).toEqual([]);
  });
  it("an origin: exactly one notice, and a restart after it was read adds none", async () => {
    const t = noted("1.2.0");
    await t.mk().tick();
    expect(t.kept).toHaveLength(1);
    t.kept[0].read = true;
    await t.mk().tick();
    expect(t.kept).toHaveLength(1);
  });
});
