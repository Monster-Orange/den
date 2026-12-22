import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, describe, expect, it } from "@jest/globals";
import { mineAsks } from "../../../src/coach/asks.js";
import {
  coachApplyFor,
  coachCovered,
  type CoachPersona,
} from "../../../src/coach/findings.js";
import {
  handleCoachRoute,
  type CoachRouteDeps,
} from "../../../src/coach/coach-routes.js";
import { createRunTracker } from "../../../src/coach/run-state.js";
import { COACH_DEFAULTS } from "../../../src/coach/settings.js";
import type { CoachPage } from "../../../src/coach/page-shape.js";
import { markHidden } from "../../../src/coach/hidden-paths.js";
import { coachToldLog } from "../../../src/coach/told.js";
import { previewAdd } from "../../../src/coach/ui/coach-improve.js";

const persona = (over: Partial<CoachPersona> = {}): CoachPersona => ({
  instructions: "Base.",
  allowedCommands: [],
  shipped: false,
  ...over,
});
const of = (p: CoachPersona) => () => p;
const finding = (kind: string, over: object = {}) => ({
  kind,
  persona: "worker",
  workspace: "shop",
  ...over,
});
const refused = [
  { label: "cd", n: 27 },
  { label: "Read", n: 21, paths: ["/x/a"] },
  { label: "sleep", n: 10 },
];
const apply = (f: object, p: CoachPersona, allow: string[] = []) =>
  coachApplyFor(f as never, () => true, of(p), allow);
const after = (a: ReturnType<typeof apply>) =>
  persona({ instructions: String(a!.args.instructions) });

const tmp: string[] = [];
afterEach(() => {
  for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("issue 3379: a change is offered only when it changes something", () => {
  it("no subagent change when the persona already uses that model", () => {
    const f = finding("subagent_opus");
    expect(apply(f, persona({ subagentModel: "sonnet" }))).toBeUndefined();
    expect(apply(f, persona())).toBeDefined();
    expect(
      coachCovered(
        f as never,
        () => true,
        of(persona({ subagentModel: "sonnet" })),
      ),
    ).toBe(true);
    expect(coachCovered(f as never, () => true, of(persona()))).toBe(false);
  });

  it("a second finding on the same persona is covered, not dead", () => {
    const f = finding("denials", { refused });
    const once = after(apply(f, persona()));
    expect(apply(f, once)).toBeUndefined();
    expect(coachCovered(f as never, () => true, of(once))).toBe(true);
  });

  it("a second finding with a new refusal still adds only that one", () => {
    const once = after(apply(finding("denials", { refused }), persona()));
    const more = finding("denials", {
      refused: [...refused, { label: "rm", n: 3 }],
    });
    const a = apply(more, once)!;
    expect(a.add).toContain("`rm`");
    expect(a.add).not.toContain("sleep");
  });

  it("cd and sleep get their own way instead of a stop-asking line", () => {
    const a = apply(finding("denials", { refused }), persona())!;
    expect(a.add!.split("\n")).toHaveLength(2);
    expect(a.add).not.toContain("`cd`");
    expect(a.add).not.toContain("`sleep`");
    expect(a.add).not.toContain("Read");
  });

  it("a rule the persona already allows is not offered again", () => {
    const f = finding("denials", {
      refused: [{ label: "gh pr", rule: "gh pr", n: 2 }],
    });
    const has = persona({ allowedCommands: ["gh pr"] });
    expect(apply(f, has, ["gh pr"])?.args.allowedCommands).toBeUndefined();
  });

  it("the preview keeps the other lines when a rule is ticked", () => {
    const list = [
      { label: "cd", n: 2 },
      { label: "gh pr", rule: "gh pr", n: 1 },
      { label: "Read", n: 1 },
    ];
    const a = apply(finding("denials", { refused: list }), persona())!;
    const out = previewAdd(a.add, list, ["gh pr"]);
    expect(out).not.toContain("`gh pr`");
    expect(out.split("\n")).toHaveLength(1);
  });

  it("keeps the refused Read path and gives cd and sleep no rule", async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-coach-3379-"));
    tmp.push(d);
    const at = "2026-12-21T12:00:00.000Z";
    const lines = (
      [
        ["a", "Bash", { command: "cd app && npm test" }],
        ["b", "Bash", { command: "sleep 30" }],
        ["c", "Read", { file_path: "/x/secret.txt" }],
      ] as const
    ).flatMap(([id, name, input]) => [
      {
        type: "assistant",
        timestamp: at,
        message: { content: [{ type: "tool_use", id, name, input }] },
      },
      {
        type: "user",
        timestamp: at,
        message: {
          content: [
            {
              type: "tool_result",
              tool_use_id: id,
              is_error: true,
              content: "Permission to use it was denied.",
            },
          ],
        },
      },
    ]);
    const f = path.join(d, "s.jsonl");
    fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join("\n"));
    expect((await mineAsks(f)).refused).toMatchObject([
      { label: "cd" },
      { label: "sleep" },
      { label: "Read", path: "/x/secret.txt" },
    ]);
    expect((await mineAsks(f)).refused!.map((r) => r.rule)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});

const F = (id: string, over: object = {}) => ({
  id,
  kind: id.split(":")[0],
  agent: id.split(":")[1],
  workspace: "shop",
  title: "t",
  evidence: { denials_per_day: 5 },
  proposal: "p",
  window: { from: "", to: "", days: 7 },
  apply: { action: "persona_update" },
  ...over,
});

async function page(
  open: object[],
  stopped: string[] = [],
  told: Record<string, string> = {},
) {
  let body: unknown;
  const deps = {
    sendJson: (_r: unknown, b: unknown) => void (body = b),
    notAPerson: () => false,
    settings: () => ({ ...COACH_DEFAULTS, enabled: true }),
    latest: () => ({
      version: 1,
      ranAt: "2026-12-22T06:00:00.000Z",
      window: { from: "", to: "", days: 7 },
      agents: [],
    }),
    findings: () => ({ open, dismissed: [], improved: {} }),
    tracker: createRunTracker(),
    told: { read: () => told },
    running: async (agent: string) => !stopped.includes(agent),
  } as unknown as CoachRouteDeps;
  await handleCoachRoute(
    { method: "GET" } as never,
    {} as never,
    "/api/coach/page",
    deps,
  );
  return body as CoachPage;
}

describe("issue 3379: Worth doing holds only what works now", () => {
  it("an applied finding and one with nothing to change are not worth", async () => {
    const p = await page([
      F("denials:a"),
      F("denials:c", { apply: undefined, covered: "worker" }),
      F("denials:d", { applied: { state: "failed" } }),
    ]);
    expect(p.worth.map((f) => f.id).sort()).toEqual(["denials:a", "denials:d"]);
  });

  it("a stopped agent's row says so", async () => {
    const p = await page([F("denials:a"), F("denials:b")], ["b"]);
    const row = (id: string) => p.worth.find((f) => f.id === id)!;
    expect(row("denials:a").stopped).toBeUndefined();
    expect(row("denials:b").stopped).toBe(true);
  });

  it("the server agent's own finding with no change is not worth", async () => {
    const p = await page([
      F("polling:server-agent", { workspace: "den-server", apply: undefined }),
    ]);
    expect(p.worth).toEqual([]);
    expect(p.also.map((f) => f.canImprove)).toEqual([false]);
  });
});

describe("issue 3379: refused paths are short, and say when none can open them", () => {
  it("is project-relative, else under ~, and marks Den's state folder", () => {
    const paths = [
      "/work/shop/src/a.ts",
      path.join(os.homedir(), "notes/b.md"),
      "/state/den/audit.jsonl",
    ];
    const [r] = markHidden(
      [{ label: "Read", n: 3, paths }],
      "/state/den",
      "/work/shop",
    );
    expect(r!.paths).toEqual([
      { path: "src/a.ts" },
      { path: "~/notes/b.md" },
      { path: "/state/den/audit.jsonl", hidden: true },
    ]);
  });
});

describe("issue 3379: applied and told rows", () => {
  it("an applied finding stays where it was, with when and Undo", async () => {
    const at = "2026-12-22T17:42:00.000Z";
    const p = await page([
      F("denials:b", {
        apply: undefined,
        applied: { state: "applied", at, undo: true },
      }),
    ]);
    expect(p.worth).toMatchObject([
      { canImprove: false, applied: { at, undo: true } },
    ]);
  });

  it("a told finding carries when", async () => {
    const at = "2026-12-22T17:51:00.000Z";
    const p = await page([F("denials:a")], [], { "denials:a": at });
    expect(p.worth[0]!.told).toBe(at);
  });

  it("a finding that left the report can be told again", () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-told-3379-"));
    tmp.push(d);
    const log = coachToldLog(() => d);
    log.mark("a", "2026-12-22T00:00:00.000Z");
    log.mark("b", "2026-12-22T00:00:00.000Z");
    log.keep(new Set(["b"]));
    expect(Object.keys(log.read())).toEqual(["b"]);
  });
});

describe("issue 3379: a bare tool is never named in the persona", () => {
  const onlyRead = (paths: { path: string; hidden?: true }[]) =>
    finding("denials", { refused: [{ label: "Read", n: 9, paths }] });

  it("names only the files no setting can open", () => {
    const f = onlyRead([
      { path: "src/a.ts" },
      { path: "/state/audit.jsonl", hidden: true },
    ]);
    const a = apply(f, persona())!;
    expect(a.add).toContain("`/state/audit.jsonl`");
    expect(a.add).not.toContain("src/a.ts");
    expect(a.add).not.toContain("`Read`");
    expect(coachCovered(f as never, () => true, of(after(a)))).toBe(true);
  });

  it("with nothing hidden there is nothing to apply, and nothing applied", () => {
    const f = onlyRead([{ path: "src/a.ts" }]);
    expect(apply(f, persona())).toBeUndefined();
    expect(coachCovered(f as never, () => true, of(persona()))).toBe(false);
  });
});

describe("issue 3379: an allowed command is never also told to stop", () => {
  const list = [
    { label: "gh pr", rule: "gh pr", n: 4 },
    { label: "rm", n: 2 },
  ];
  const f = finding("denials", { refused: list });
  const gh = (allow: string[], edit?: string) =>
    coachApplyFor(f as never, () => true, of(persona()), allow, edit)!;

  it("built by Den", () => {
    const a = gh(["gh pr"]);
    expect(a.args.allowedCommands).toEqual(["gh pr"]);
    expect(String(a.args.instructions)).not.toContain("`gh pr`");
  });

  it("and when the person had edited the text before ticking it", () => {
    const edit = `${gh([]).add}\n- Keep \`gh pr\` output short.`;
    const a = gh(["gh pr"], edit);
    const text = String(a.args.instructions);
    expect(a.args.allowedCommands).toEqual(["gh pr"]);
    expect(text).toContain("`rm`");
    expect(text.match(/`gh pr`/g)).toHaveLength(1);
  });
});
