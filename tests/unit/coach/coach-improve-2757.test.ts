import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, describe, expect, it } from "@jest/globals";
import { mineAsks } from "../../../src/coach/asks.js";
import {
  coachApplyFor,
  type CoachPersona,
} from "../../../src/coach/findings.js";

const persona = (over: Partial<CoachPersona> = {}): CoachPersona => ({
  instructions: "Base.",
  allowedCommands: ["npm test"],
  shipped: false,
  ...over,
});
const of = (p: CoachPersona | null) => () => p;
const finding = (kind: string, over: object = {}) => ({
  kind,
  persona: "worker",
  workspace: "shop",
  ...over,
});
const refused = [
  { label: "gh pr", rule: "gh pr", n: 9 },
  { label: "Write", n: 4 },
];
const addedTo = (kind: string, args: Record<string, unknown>) => {
  const text = String(args.instructions);
  expect(text.startsWith("Base.\n\n")).toBe(true);
  expect(text).toContain(`<!-- coach:${kind} -->`);
};

describe("Improve: the change built from a finding", () => {
  it.each(["ask_r12", "polling"])(
    "%s adds its instruction to the agent's persona",
    (kind) => {
      const a = coachApplyFor(finding(kind), () => true, of(persona()))!;
      expect(a.action).toBe("persona_update");
      expect(a.args).toMatchObject({ id: "worker", project: "shop" });
      expect(a.args.copy).toBeUndefined();
      addedTo(kind, a.args);
      expect(String(a.args.instructions)).toContain(a.add!);
    },
  );

  it("saves to a copy when the persona is one Den or the distribution ships", () => {
    const a = coachApplyFor(
      finding("polling"),
      () => true,
      of(persona({ shipped: true })),
    )!;
    expect(a.args.copy).toBe(true);
  });

  it("offers nothing when the persona already has that instruction", () => {
    const has = persona({ instructions: "Base.\n\n<!-- coach:polling -->\nx" });
    expect(
      coachApplyFor(finding("polling"), () => true, of(has)),
    ).toBeUndefined();
  });

  it("offers nothing without a persona to change", () => {
    expect(
      coachApplyFor(finding("polling"), () => true, of(null)),
    ).toBeUndefined();
  });

  it("refused often: tells the agent to stop asking, unless a rule is chosen", () => {
    const f = finding("denials", { refused });
    const stop = coachApplyFor(f, () => true, of(persona()))!;
    addedTo("denials", stop.args);
    expect(stop.args.allowedCommands).toBeUndefined();
    expect(stop.add).toContain(refused[0].label);
    expect(stop.add).not.toContain("Write");
  });

  it("refused often: a chosen rule becomes an allow rule and isn't banned", () => {
    const f = finding("denials", { refused });
    const a = coachApplyFor(f, () => true, of(persona()), ["gh pr"])!;
    expect(a.args.allowedCommands).toEqual(["npm test", "gh pr"]);
    expect(a?.add ?? "").not.toContain(refused[0].label);
    expect(a?.add ?? "").not.toContain("Write");
  });

  it("refused often: never allows a rule the finding didn't offer", () => {
    const f = finding("denials", { refused });
    const a = coachApplyFor(f, () => true, of(persona()), ["rm", "Write"])!;
    expect(a.args.allowedCommands).toBeUndefined();
  });
});

const tmp: string[] = [];
afterEach(() => {
  for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("mineAsks: what an agent was refused", () => {
  it("keeps each refused action, with a rule only for a plain two-word command", async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-coach-ref-"));
    tmp.push(d);
    const at = "2026-12-14T12:00:00.000Z";
    const use = (id: string, name: string, input: object) => ({
      type: "assistant",
      timestamp: at,
      message: { content: [{ type: "tool_use", id, name, input }] },
    });
    const no = (id: string) => ({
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
    });
    const f = path.join(d, "s.jsonl");
    fs.writeFileSync(
      f,
      [
        use("a", "Bash", { command: "gh pr merge 1" }),
        no("a"),
        use("b", "Bash", { command: "rm -rf build" }),
        no("b"),
        use("c", "Write", { file_path: "/x" }),
        no("c"),
      ]
        .map((l) => JSON.stringify(l))
        .join("\n"),
    );
    expect((await mineAsks(f)).refused!.map((r) => [r.label, r.rule])).toEqual([
      ["gh pr", "gh pr"],
      ["rm", undefined],
      ["Write", undefined],
    ]);
  });
  it("keeps a poll's text with any secret in it redacted", async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-coach-poll-"));
    tmp.push(d);
    const secret = `ghp_${"a1B2".repeat(6)}`;
    const f = path.join(d, "s.jsonl");
    fs.writeFileSync(
      f,
      JSON.stringify({
        type: "assistant",
        timestamp: "2026-12-14T12:00:00.000Z",
        message: {
          content: [
            {
              type: "tool_use",
              id: "p",
              name: "Bash",
              input: { command: `sleep 30 # ${secret}` },
            },
          ],
        },
      }),
    );
    const polls = (await mineAsks(f)).polls!;
    expect(polls).toHaveLength(1);
    expect(polls[0]!.text).not.toContain(secret);
  });

  it("counts a refusal only when the tool result was an error", async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-coach-ok-"));
    tmp.push(d);
    const at = "2026-12-14T12:00:00.000Z";
    const f = path.join(d, "s.jsonl");
    fs.writeFileSync(
      f,
      [
        {
          type: "assistant",
          timestamp: at,
          message: {
            content: [
              {
                type: "tool_use",
                id: "a",
                name: "Bash",
                input: { command: "grep denied app.log" },
              },
            ],
          },
        },
        {
          type: "user",
          timestamp: at,
          message: {
            content: [
              {
                type: "tool_result",
                tool_use_id: "a",
                content: "request denied: 3 lines",
              },
            ],
          },
        },
      ]
        .map((l) => JSON.stringify(l))
        .join("\n"),
    );
    expect((await mineAsks(f)).refused).toEqual([]);
  });
});
