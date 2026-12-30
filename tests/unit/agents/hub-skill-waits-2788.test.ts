import { hubPersonaRoute } from "../../../src/agents/hub-persona-routes.js";
import { setPrincipal } from "../../../src/sign-in/request-guard.js";
import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { createHash } from "crypto";
import { hubSkillsFor } from "../../../src/agents/hub-skill-delivery.js";
import {
  checkHubSkillAllow,
  hubSkillWaits,
  runHubSkillAllow,
} from "../../../src/agents/hub-skill-waits.js";
import { syncHubSkills } from "../../../src/hub-link/hub-skills.js";
import { hubSkillsKey } from "../../../src/shared/agents/hub-skills-store.js";
import type { AgentsResolved } from "../../../src/agents/agent-ops.js";

const sha = (b: string) => createHash("sha256").update(b).digest("hex");
const HUB = { url: "https://hub.example.test", token: "t" };
const HASH = "a".repeat(64);

interface Offer {
  name: string;
  version: number;
  script?: string;
  approved?: boolean;
  extra?: string;
  body?: string;
}

const filesOf = (o: Offer): Record<string, string> => ({
  "SKILL.md": o.body ?? `${o.name} ${o.version}\n`,
  ...(o.extra ? { [o.extra]: "terms\n" } : {}),
  ...(o.script ? { [o.script]: `echo ${o.version}\n` } : {}),
});

const row = (o: Offer) => ({
  skill: `acme:${o.name}`,
  version: o.version,
  codeHash: o.script ? HASH : null,
  codeApproved: o.script && o.approved ? HASH : null,
  hasCode: !!o.script,
  url: `${HUB.url}/acme/skills/${o.name}`,
  from: [{ kind: "company" }],
  files: Object.entries(filesOf(o)).map(([p, body]) => ({
    path: p,
    sha256: sha(body),
    bytes: body.length,
    code: p === o.script,
  })),
});

let dir: string;
let offers: Offer[] = [];
let recalled: { skill: string; version: number }[] = [];
const fake = (async (u: string) => {
  if (u.includes("/files/")) {
    const body = offers
      .flatMap((o) => Object.values(filesOf(o)))
      .find((b) => u.endsWith(sha(b)));
    return new Response(body ?? "", { status: body ? 200 : 404 });
  }
  return Response.json({ skills: offers.map(row), recalled });
}) as unknown as typeof fetch;

const sync = async (next: Offer[], askFirst: boolean, gone: number[] = []) => {
  offers = next;
  recalled = gone.map((version) => ({ skill: "acme:lint-rules", version }));
  await syncHubSkills(dir, HUB, { fetch: fake, askFirst });
};
const given = () =>
  hubSkillsFor({
    stateDir: dir,
    on: true,
    key: hubSkillsKey(HUB.url),
    workspace: "north",
    persona: { id: "builder", origin: "local" },
    ownPlugins: [],
  }).skills.map((s) => `${s.id}@${s.version}`);
const deps = () => ({ stateDir: () => dir }) as unknown as AgentsResolved;
const rows = () =>
  hubSkillWaits(dir).map((w) => [w.name, w.version, w.on, w.kind]);

const writable = (d: string) => {
  fs.chmodSync(d, 0o700);
  for (const e of fs.readdirSync(d, { withFileTypes: true }))
    if (e.isDirectory()) writable(path.join(d, e.name));
};

const TEXT1 = { name: "deploy-check", version: 1 };
const TEXT2 = { name: "deploy-check", version: 2 };
const CODE1 = {
  name: "lint-rules",
  version: 1,
  script: "lint.sh",
  approved: true,
};
const CODE2 = { ...CODE1, version: 2 };

describe("2788: skill versions that wait", () => {
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-2788-waits-"));
  });
  afterEach(() => {
    writable(dir);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("by default gives new text and approved code, and lists nothing", async () => {
    await sync([TEXT1, CODE1], false);
    await sync([TEXT2, CODE2], false);
    expect(given()).toEqual(["acme:deploy-check@2", "acme:lint-rules@2"]);
    expect(rows()).toEqual([]);
  });

  it("under Ask me first lists both, and a person's Allow gives vN", async () => {
    await sync([TEXT1, CODE1], true);
    await sync([TEXT2, CODE2], true);
    expect(rows()).toEqual([
      ["deploy-check", 2, 1, "allow"],
      ["lint-rules", 2, 1, "allow"],
    ]);
    const card = checkHubSkillAllow(deps(), { id: "acme:lint-rules" });
    if (!card.ok) throw new Error(card.error);
    expect(card.personOnly).toBe(true);
    expect(card.detailKeys?.map((k) => k?.key)).toContain(
      "ap.det.hub_skill_allow.code",
    );
    expect(await runHubSkillAllow(deps(), { ...card.args })).toMatchObject({
      ok: true,
    });
    expect(rows()).toEqual([["deploy-check", 2, 1, "allow"]]);
    expect(given()).toEqual(["acme:deploy-check@1", "acme:lint-rules@2"]);
  });

  it("refuses an agent that calls the allow", async () => {
    await sync([TEXT1], true);
    await sync([TEXT2], true);
    expect(
      checkHubSkillAllow(
        deps(),
        { id: "acme:deploy-check" },
        { agent: "builder" },
      ),
    ).toMatchObject({ ok: false, code: "person_only" });
  });

  it.each([false, true])(
    "keeps vM and offers no Allow for unapproved code (ask first: %s)",
    async (askFirst) => {
      await sync([CODE1], askFirst);
      await sync([{ ...CODE2, approved: false }], askFirst);
      expect(rows()).toEqual([["lint-rules", 2, 1, "hub"]]);
      expect(given()).toEqual(["acme:lint-rules@1"]);
      expect(
        checkHubSkillAllow(deps(), { id: "acme:lint-rules" }),
      ).toMatchObject({ ok: false, code: "nothing_to_allow" });
      await sync([CODE2], askFirst);
      expect(rows().map((r) => r[3])).toEqual(askFirst ? ["allow"] : []);
    },
  );

  it.each([false, true])(
    "stops keeping vM once Hub recalls it (ask first: %s)",
    async (askFirst) => {
      const next = { ...CODE2, approved: false };
      await sync([CODE1], askFirst);
      await sync([next], askFirst);
      expect(given()).toEqual(["acme:lint-rules@1"]);
      await sync([next], askFirst, [1]);
      expect(given()).toEqual([]);
      expect(rows()).toEqual([["lint-rules", 2, null, "hub"]]);
    },
  );

  it.each([false, true])(
    "stops keeping vM once Hub no longer offers the skill (ask first: %s)",
    async (askFirst) => {
      await sync([CODE1], askFirst);
      await sync([{ ...CODE2, approved: false }], askFirst);
      await sync([], askFirst);
      expect(given()).toEqual([]);
      expect(rows()).toEqual([]);
    },
  );

  it.each([false, true])(
    "keeps vM and offers no Allow when the approval misses a file (ask first: %s)",
    async (askFirst) => {
      await sync([CODE1], askFirst);
      await sync([{ ...CODE2, extra: "LICENSE" }], askFirst);
      expect(given()).toEqual(["acme:lint-rules@1"]);
      expect(rows()).toEqual([["lint-rules", 2, 1, "uncovered"]]);
      expect(hubSkillWaits(dir)[0]).toMatchObject({
        file: "LICENSE",
        more: 0,
      });
      expect(
        checkHubSkillAllow(deps(), { id: "acme:lint-rules" }),
      ).toMatchObject({ ok: false, code: "nothing_to_allow" });
    },
  );

  it("still asks for a skill that went away and came back", async () => {
    await sync([TEXT1], true);
    await sync([], true);
    await sync([], true);
    await sync([TEXT2], true);
    expect(given()).toEqual([]);
    expect(rows()).toEqual([["deploy-check", 2, null, "allow"]]);
  });

  it("says a version adds code when its SKILL.md runs a command", async () => {
    await sync([TEXT1], false);
    await sync([{ ...TEXT2, body: "run !`ls`\n" }], false);
    expect(hubSkillWaits(dir).map((w) => [w.kind, w.code])).toEqual([
      ["hub", true],
    ]);
  });

  it("lists a first version with unapproved code with no version in use", async () => {
    await sync([{ ...CODE1, approved: false }], false);
    expect(rows()).toEqual([["lint-rules", 1, null, "hub"]]);
  });

  it("takes a version whose approval Hub withdrew out of use", async () => {
    await sync([CODE1], false);
    await sync([{ ...CODE1, approved: false }], false);
    expect(given()).toEqual([]);
  });
});

describe("2788: the list of waiting skill versions is the person's", () => {
  it("refuses an agent before reading anything", async () => {
    const req = { url: "/api/hub/skills/waiting", method: "GET", headers: {} };
    setPrincipal(req as never, {
      kind: "agent",
      actor: "agent:a1",
      workspace: "north",
      grants: [],
      session: { name: "acme-den:north:a1" },
    });
    const got = { status: 0, body: "" };
    const res = {
      setHeader: () => undefined,
      writeHead: (s: number) => {
        got.status = s;
      },
      end: (b: string) => {
        got.body = b;
      },
    };
    await hubPersonaRoute(
      req as never,
      res as never,
      "/api/hub/skills/waiting",
      () => {
        throw new Error("read");
      },
    );
    expect([got.status, JSON.parse(got.body)]).toEqual([
      403,
      { ok: false, code: "person_only" },
    ]);
  });
});
