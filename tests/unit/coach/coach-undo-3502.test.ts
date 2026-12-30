import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import {
  linkApply,
  applyLinkOf,
  unlinkApply,
} from "../../../src/coach/applies.js";
import { coachRelies } from "../../../src/coach/findings.js";
import { coachUndo } from "../../../src/coach/undo.js";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";

let dir = "";
let file = "";
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-undo-")));
  file = path.join(dir, "worker.md");
  fs.writeFileSync(file, persona("x-base", ["ls"]));
  record(["ls"]);
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function persona(body: string, allow: string[], model?: string) {
  const front = ["name: be-dev"];
  if (allow.length)
    front.push("allowed_commands:", ...allow.map((r) => `  - ${r}`));
  if (model) front.push(`subagent_model: ${model}`);
  return `---\n${front.join("\n")}\n---\n\n${body}\n`;
}
const record = (allow: string[]) =>
  writeRecord(dir, {
    id: "worker",
    persona: "be-dev",
    runtime: "claude",
    workspace: "shop",
    cwd: dir,
    session: { backend: "den-pty", id: "s" },
    sessionName: "shop-worker",
    startedAt: "2026-11-22T00:00:00.000Z",
    allow,
  } as never);

const read = () => fs.readFileSync(file, "utf-8");
const body = () => read().split("\n---\n")[1]!.trim();
const allow = () =>
  [...read().matchAll(/^ {2}- (.+)$/gm)].map((m) => m[1] as string);
const agentAllow = () => readRecord(dir, "worker")?.allow;
const undo = () => coachUndo(dir, () => file);

interface Change {
  block?: string;
  rules?: string[];
  relies?: string[];
  model?: string;
  old?: boolean;
}

function apply(id: string, c: Change) {
  const u = undo();
  const start = u.start("be-dev", "shop");
  const was = start.before ?? "";
  const text = was ? was.split("\n---\n")[1]!.trim() : "x-base";
  const had = [...was.matchAll(/^ {2}- (.+)$/gm)].map((m) => m[1] as string);
  fs.writeFileSync(
    file,
    persona(
      c.block ? `${text}\n\n${c.block}` : text,
      [...new Set([...had, ...(c.rules ?? [])])],
      c.model ?? /^subagent_model: (.+)$/m.exec(was)?.[1],
    ),
  );
  const done = u.finish(start, "worker", c.rules ?? [], c.relies ?? []);
  if (c.old) {
    delete done.rules;
    delete done.relies;
    delete done.agent;
    delete done.seed;
  }
  linkApply(dir, id, `a-${id}`, "2026-12-28T00:00:00.000Z", 1, done);
}

function takeBack(id: string, u = undo()) {
  const ok = u.run(applyLinkOf(dir, id)!.undo!, id);
  if (ok) unlinkApply(dir, id);
  return ok;
}

const A = "<!-- coach:polling -->\n- x-poll";
const B = "<!-- coach:ask_r12 -->\n- x-ask";

describe("issue 3502: two applies on one persona file", () => {
  it.each([
    ["polling", "ask_r12", B, "npm view"],
    ["ask_r12", "polling", A, "gh pr"],
  ])("undoes %s alone and leaves %s", (first, other, block, rule) => {
    apply("polling", { block: A, rules: ["gh pr"] });
    apply("ask_r12", { block: B, rules: ["npm view"] });
    expect(takeBack(first)).toBe(true);
    expect(body()).toBe(`x-base\n\n${block}`);
    expect(allow()).toEqual(["ls", rule]);
    expect(agentAllow()).toEqual(allow());
    expect(takeBack(other)).toBe(true);
    expect(read()).toBe(persona("x-base", ["ls"]));
    expect(agentAllow()).toEqual(["ls"]);
  });

  it.each([
    ["polling", "ask_r12"],
    ["ask_r12", "polling"],
  ])("keeps a shared allow rule until both are undone (%s first)", (x, y) => {
    apply("polling", { block: A, rules: ["gh pr"] });
    apply("ask_r12", { block: B, rules: ["gh pr"] });
    expect(takeBack(x)).toBe(true);
    expect(allow()).toEqual(["ls", "gh pr"]);
    expect(agentAllow()).toEqual(["ls", "gh pr"]);
    expect(takeBack(y)).toBe(true);
    expect(read()).toBe(persona("x-base", ["ls"]));
    expect(agentAllow()).toEqual(["ls"]);
  });

  it("keeps the shared rule when the file is exactly as the apply left it", () => {
    apply("polling", { block: A, rules: ["gh pr"] });
    const left = read();
    apply("ask_r12", { rules: ["gh pr"] });
    expect(read()).toBe(left);
    expect(takeBack("polling")).toBe(true);
    expect(body()).toBe("x-base");
    expect(allow()).toEqual(["ls", "gh pr"]);
    expect(agentAllow()).toEqual(["ls", "gh pr"]);
    expect(takeBack("ask_r12")).toBe(true);
    expect(allow()).toEqual(["ls"]);
    expect(agentAllow()).toEqual(["ls"]);
  });

  const first = "<!-- coach:denials -->\n- Stop asking for `curl`.";
  const second = "<!-- coach:denials -->\n- Stop asking for `wget`.";
  const twice = () => {
    apply("denials:a", { block: first });
    apply("denials:b", { block: second, relies: ["`curl`"] });
  };

  it("denials twice: the first one's lines stay while the second relies on them", () => {
    twice();
    expect(takeBack("denials:a")).toBe(true);
    expect(body()).toBe(`x-base\n\n${first}\n\n${second}`);
    expect(takeBack("denials:b")).toBe(true);
    expect(body()).toBe("x-base");
  });

  it("denials twice, second first: each takes back its own lines", () => {
    twice();
    expect(takeBack("denials:b")).toBe(true);
    expect(body()).toBe(`x-base\n\n${first}`);
    expect(takeBack("denials:a")).toBe(true);
    expect(body()).toBe("x-base");
  });

  it.each([
    ["polling:a", "polling:b"],
    ["polling:b", "polling:a"],
  ])("same kind twice (%s first): the text goes with the last one", (x, y) => {
    apply("polling:a", { block: A });
    apply("polling:b", {
      rules: ["gh pr"],
      relies: ["<!-- coach:polling -->"],
    });
    expect(takeBack(x)).toBe(true);
    expect(body()).toBe(`x-base\n\n${A}`);
    expect(takeBack(y)).toBe(true);
    expect(body()).toBe("x-base");
    expect(allow()).toEqual(["ls"]);
  });
});

describe("issue 3502: a person's edits", () => {
  it("keeps an edit elsewhere in the file", () => {
    apply("polling", { block: A, rules: ["gh pr"] });
    fs.writeFileSync(
      file,
      read().replace("x-base", "x-base-w") + "\n- x-mine\n",
    );
    expect(takeBack("polling")).toBe(true);
    expect(body()).toBe("x-base-w\n\n- x-mine");
    expect(allow()).toEqual(["ls"]);
  });

  it("refuses, changing nothing, when the added lines were edited", () => {
    apply("polling", { block: A, rules: ["gh pr"] });
    fs.writeFileSync(file, read().replace("x-poll", "x-changed"));
    const edited = read();
    expect(takeBack("polling")).toBe(false);
    expect(read()).toBe(edited);
    expect(agentAllow()).toEqual(["ls", "gh pr"]);
  });

  it("takes back the model line, and refuses once a person changed it", () => {
    apply("subagent_opus:a", { model: "sonnet" });
    fs.writeFileSync(file, read().replace("x-base", "x-other"));
    const edited = read();
    fs.writeFileSync(file, edited.replace("sonnet", "haiku"));
    expect(takeBack("subagent_opus:a")).toBe(false);
    fs.writeFileSync(file, edited);
    expect(takeBack("subagent_opus:a")).toBe(true);
    expect(read()).toBe(persona("x-other", ["ls"]));
  });
});

describe("issue 3502: applies saved by 0.4.129 and 0.4.130", () => {
  it("undoes the first of two", () => {
    apply("polling", { block: A, old: true });
    apply("ask_r12", { block: B, old: true });
    expect(takeBack("polling")).toBe(true);
    expect(body()).toBe(`x-base\n\n${B}`);
  });

  it("keeps a rule another finding still asks for", () => {
    apply("polling", { block: A, rules: ["gh pr"], old: true });
    apply("ask_r12", { block: B, old: true });
    const asking = coachUndo(dir, () => file, {
      asksOf: (id) =>
        id === "ask_r12" ? { rules: ["gh pr"], texts: [] } : null,
    });
    expect(takeBack("polling", asking)).toBe(true);
    expect(allow()).toEqual(["ls", "gh pr"]);
  });

  it.each([
    ["polling", {}, true],
    ["denials:a", { rules: ["gh pr"] }, false],
    ["subagent_opus:a", { model: "sonnet" }, false],
  ])("one that made the copy, changed since: %s", (id, extra, can) => {
    fs.rmSync(file);
    apply(id, { block: A, ...extra, old: true });
    fs.appendFileSync(file, "\n- x-mine\n");
    expect(takeBack(id)).toBe(can);
  });

  it("one that made the copy, untouched: the copy goes", () => {
    fs.rmSync(file);
    apply("denials:a", { block: A, rules: ["gh pr"], old: true });
    expect(takeBack("denials:a")).toBe(true);
    expect(fs.existsSync(file)).toBe(false);
  });
});

describe("issue 3502: what an apply relies on", () => {
  it("is the text already in the persona that the finding asks for", () => {
    const now = () => ({
      instructions: "- Stop asking for `curl`.",
      allowedCommands: [],
      shipped: false,
    });
    const f = {
      kind: "denials",
      persona: "be-dev",
      workspace: "shop",
      refused: [{ label: "curl" }, { label: "wget" }],
    };
    expect(coachRelies(f as never, now)).toEqual(["`curl`"]);
  });
});

describe("issue 3502: front matter Undo can't read", () => {
  it.each([
    ["is broken", (t: string) => t.replace("name: be-dev", "d: a: b: c")],
    [
      "has the rules as plain text",
      (t: string) =>
        t.replace(
          /allowed_commands:\n(?: {2}- .+\n)+/,
          "allowed_commands: gh pr\n",
        ),
    ],
    ["is gone", (t: string) => t.slice(t.indexOf("x-base"))],
  ])("refuses and changes nothing when it %s", (_w, broken) => {
    apply("polling", { block: A, rules: ["gh pr"] });
    const hand = broken(read());
    expect(hand).not.toBe(read());
    fs.writeFileSync(file, hand);
    expect(takeBack("polling")).toBe(false);
    expect(read()).toBe(hand);
    expect(applyLinkOf(dir, "polling")).toBeTruthy();
    expect(agentAllow()).toEqual(["ls", "gh pr"]);
  });

  it("refuses when the model line is no longer text", () => {
    apply("subagent_opus:a", { model: "sonnet" });
    fs.writeFileSync(file, read().replace("sonnet", "[sonnet]"));
    expect(takeBack("subagent_opus:a")).toBe(false);
  });
});

describe("issue 3502: an older apply that made the copy", () => {
  const D = "<!-- coach:denials -->\n- x-deny `gh pr`";
  const shipped = (text: string) => {
    const from = path.join(dir, "shipped.md");
    fs.writeFileSync(from, text);
    return coachUndo(dir, () => file, { sourceOf: () => from });
  };
  const made = (id: string, c: Change) => {
    fs.rmSync(file);
    apply(id, { ...c, old: true });
    fs.appendFileSync(file, "\n- x-mine\n");
  };

  it.each([
    ["denials:a", { block: D, rules: ["gh pr"] }],
    ["subagent_opus:a", { block: A, model: "sonnet" }],
  ])("is rebuilt from the shipped persona: %s", (id, c) => {
    made(id, c);
    const u = shipped(persona("x-base", []));
    expect(u.lost!(applyLinkOf(dir, id)!.undo!, id)).toBe(false);
    expect(takeBack(id, u)).toBe(true);
    expect(read()).toBe(persona("x-base\n\n- x-mine", []));
    expect(agentAllow()).toEqual(["ls"]);
  });

  it.each([
    ["subagent_opus:a", { model: "sonnet" }],
    ["denials:a", { rules: ["gh pr"] }],
  ])("is rebuilt when it added no text: %s", (id, c) => {
    made(id, c);
    const u = shipped(persona("x-base", []));
    expect(u.lost!(applyLinkOf(dir, id)!.undo!, id)).toBe(false);
    expect(takeBack(id, u)).toBe(true);
    expect(read()).toBe(persona("x-base\n\n- x-mine", []));
    expect(agentAllow()).toEqual(["ls"]);
  });

  it("can't be rebuilt when a rule may be one the shipped persona dropped", () => {
    fs.writeFileSync(file, persona("x-base", ["curl"]));
    const before = persona("x-base", ["curl", "gh pr"]);
    fs.rmSync(file);
    apply("denials:a", { rules: ["gh pr"], old: true });
    fs.writeFileSync(file, before);
    const link = applyLinkOf(dir, "denials:a")!.undo!;
    link.after = before;
    fs.appendFileSync(file, "\n- x-mine\n");
    const u = shipped(persona("x-base", []));
    expect(u.lost!(link, "denials:a")).toBe(true);
    expect(u.run(link, "denials:a")).toBe(false);
    expect(allow()).toEqual(["curl", "gh pr"]);
  });

  it("takes back a rule its finding names, the agent having had it", () => {
    record(["ls", "gh pr"]);
    made("denials:a", { rules: ["gh pr"] });
    const from = path.join(dir, "shipped.md");
    fs.writeFileSync(from, persona("x-base", []));
    const u = coachUndo(dir, () => file, {
      sourceOf: () => from,
      asksOf: () => ({ rules: ["gh pr"], texts: [] }),
    });
    expect(takeBack("denials:a", u)).toBe(true);
    expect(allow()).toEqual([]);
    expect(agentAllow()).toEqual(["ls", "gh pr"]);
  });

  it("can't be rebuilt when nothing says what it changed", () => {
    made("subagent_opus:a", { model: "sonnet" });
    const u = shipped(persona("x-base", [], "sonnet"));
    const link = applyLinkOf(dir, "subagent_opus:a")!.undo!;
    expect(u.lost!(link, "subagent_opus:a")).toBe(true);
    expect(takeBack("subagent_opus:a", u)).toBe(false);
  });

  it.each([
    ["grew", "x-base\n\nx-new"],
    ["shrank", "x-bas"],
    ["changed", "x-else"],
  ])("can't be rebuilt once the shipped persona %s", (_w, now) => {
    made("denials:a", { block: D, rules: ["gh pr"] });
    const u = shipped(persona(now, []));
    const before = read();
    expect(u.lost!(applyLinkOf(dir, "denials:a")!.undo!, "denials:a")).toBe(
      true,
    );
    expect(takeBack("denials:a", u)).toBe(false);
    expect(read()).toBe(before);
  });
});

describe("issue 3502: a copy a second finding relies on", () => {
  const D = "<!-- coach:denials -->\n- x-deny `gh pr`.";
  const needs = { rules: ["gh pr"], texts: [] as string[] };
  const asking = (texts: string[], from?: string) =>
    coachUndo(dir, () => file, {
      asksOf: () => ({ ...needs, texts }),
      ...(from ? { sourceOf: () => from } : {}),
    });
  const two = (id: string, block: string, rules: string[]) => {
    fs.rmSync(file);
    apply(`${id}:a`, { block, rules, old: true });
    apply(`${id}:b`, { old: true });
  };

  it("keeps the copy for polling until the second is undone", () => {
    two("polling", A, []);
    const u = asking(["<!-- coach:polling -->"]);
    expect(takeBack("polling:a", u)).toBe(true);
    expect(body()).toBe(`x-base\n\n${A}`);
    expect(takeBack("polling:b", u)).toBe(true);
    expect(body()).toBe("x-base");
  });

  it("refuses for denials when what was added can't be told", () => {
    two("denials", D, ["gh pr"]);
    const before = read();
    const u = asking(["`gh pr`"]);
    expect(u.lost!(applyLinkOf(dir, "denials:a")!.undo!, "denials:a")).toBe(
      true,
    );
    expect(takeBack("denials:a", u)).toBe(false);
    expect(read()).toBe(before);
  });

  it("keeps the shared lines for denials when the shipped persona tells", () => {
    two("denials", D, ["gh pr"]);
    const from = path.join(dir, "shipped.md");
    fs.writeFileSync(from, persona("x-base", []));
    expect(takeBack("denials:a", asking(["`gh pr`"], from))).toBe(true);
    expect(body()).toBe(`x-base\n\n${D}`);
    expect(allow()).toEqual(["gh pr"]);
  });
});

describe("issue 3502: what is left to take out by hand", () => {
  const D = "<!-- coach:denials -->\n- x-deny `gh pr`.";
  const left = (id: string) =>
    undo().leftovers!(applyLinkOf(dir, id)!.undo!, id);

  it("lists the added lines and the apply's own rule", () => {
    fs.rmSync(file);
    apply("denials:a", { block: D, rules: ["gh pr"], old: true });
    expect(left("denials:a")).toEqual({
      remove: [...D.split("\n"), "allowed_commands: gh pr"],
      change: [],
    });
  });

  it("names the model line, and no other finding's lines", () => {
    apply("polling:a", { block: A });
    apply("subagent_opus:a", { model: "sonnet", old: true });
    expect(left("subagent_opus:a")).toEqual({
      remove: [],
      change: ["subagent_model: sonnet"],
    });
  });

  it.each([
    ["changed", "haiku"],
    ["removed", null],
  ])("leaves a model line a person has %s: that is an edit", (_w, to) => {
    apply("subagent_opus:a", { model: "sonnet", old: true });
    const link = applyLinkOf(dir, "subagent_opus:a")!.undo!;
    link.before = null;
    fs.writeFileSync(
      file,
      read().replace(
        "subagent_model: sonnet\n",
        to ? `subagent_model: ${to}\n` : "",
      ),
    );
    const u = undo();
    expect(u.lost!(link, "subagent_opus:a")).toBe(false);
    expect(u.run(link, "subagent_opus:a")).toBe(false);
    expect(u.leftovers!(link, "subagent_opus:a").change).toEqual([]);
  });
});
