import { describe, expect, it } from "@jest/globals";
import {
  applyParts,
  improveDialogBody,
  readWill,
} from "../../../src/coach/ui/coach-improve.js";

const finding = (over: object = {}) => ({
  id: "denials:builder",
  kind: "denials",
  agent: "builder",
  workspace: "shop",
  persona: "developer",
  refused: [
    {
      label: "Read",
      n: 4,
      paths: [
        { path: "~/logs/a.log" },
        { path: "~/logs/b.log" },
        { path: "~/.ssh/config", hidden: true },
      ],
    },
  ],
  reads: [
    {
      path: "/h/logs",
      shown: "~/logs",
      for: ["~/logs/a.log", "~/logs/b.log"],
    },
  ],
  ...over,
});

describe("issue 3379: the dialog's places to read", () => {
  it("one box per folder, with the agent's setting link; none for a closed path", () => {
    const html = improveDialogBody(finding());
    expect(html.match(/data-grant="\/h\/logs"/g)).toHaveLength(1);
    expect(html.match(/type="checkbox"/g)).toHaveLength(1);
    expect(html).toContain('href="/?settings=project-agents.reads.builder');
    expect(html).toContain('data-note="coach-hidden"');
    expect(html).toContain("co.im.worktrees");
  });

  it("a file only offer says so", () => {
    const html = improveDialogBody(
      finding({
        reads: [
          {
            path: "/h/logs/a.log",
            shown: "~/logs/a.log",
            file: true,
            for: ["~/logs/a.log"],
          },
        ],
      }),
    );
    expect(html).toContain("co.im.read.file");
  });

  it("Apply will names a place only when ticked, in the warning colour", () => {
    expect(readWill(finding(), [])).toBe("");
    const will = readWill(finding(), ["/h/logs"]);
    expect(will).toContain('class="co-warn"');
    expect(will).toContain("co.ap.will.read");
  });

  it("a finding with only places to read offers Improve", () => {
    const p = applyParts(finding(), false);
    expect(p.buttons).toContain('data-act="coach-improve"');
  });

  it("a place waiting for Allow says so, with a way to the bell", () => {
    const p = applyParts(
      finding({
        applied: {
          state: "waiting",
          approval: "a1",
          lines: true,
          reads: [{ path: "~/logs", state: "waiting" }],
        },
      }),
      false,
    );
    expect(p.line).toContain("co.ap.waiting.reads.lines");
    expect(p.line).toContain('data-act="coach-bell"');
    expect(p.chip).toContain("co.ap.waiting");
  });
});
