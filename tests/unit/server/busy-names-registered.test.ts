import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "@jest/globals";
import { browserEntries } from "../helpers/browser-files.js";

const PUBLIC = path.join(process.cwd(), "src", "ui", "server", "public");

const NOT_LITERAL: Record<
  string,
  { calls: number; names?: string[]; pass?: string }
> = {
  "bell.js `decide-${decision}`": {
    calls: 1,
    names: ["decide-allow", "decide-deny"],
  },
  "address-card.js name": {
    calls: 1,
    names: ["check-edge-address", "edge-take-over"],
  },
  "../../../settings/ui/settings-ui-devices.js name": {
    calls: 1,
    names: ["push-test", "push-forget"],
  },
  "../../../settings/ui/settings-ui-projects.js kind": {
    calls: 3,
    names: ["save", "follow-project", "remove-mcp", "add-feed", "remove-feed"],
  },
  "../../../coach/ui/coach-tab.js name": {
    calls: 1,
    names: ["coach-dismiss", "coach-apply", "coach-tell",
    "coach-unapply", "coach-undismiss", "coach-counts"],
  },
  "../../../page-frame/ui/shell.js name": {
    calls: 2,
    pass: "denShell.busyAction and holdDots hand the page's name to the kit",
  },
  "agents-page.js ...a)": {
    calls: 1,
    pass: "a context's busyAction is window.denShell.busyAction",
  },
};

function registered(): Set<string> {
  const src = fs.readFileSync(
    path.join(PUBLIC, "../../../page-kit/ui/busy-den.js"),
    "utf-8",
  );
  return new Set(
    [...src.matchAll(/^ {2}"?([a-z0-9-]+)"?: \{/gm)].map((m) => m[1]!),
  );
}

interface Use {
  file: string;
  line: number;
  name: string;
}

function scan(): { used: Use[] } {
  const used: Use[] = [];
  for (const f of browserEntries(PUBLIC).sort()) {
    if (!/\.(js|html)$/.test(f) || f === "../../../page-kit/ui/busy-den.js")
      continue;
    const src = fs.readFileSync(path.join(PUBLIC, f), "utf-8");
    for (const m of src.matchAll(/\bbusyAction\(\s*([^\s,]+)\s*,/g)) {
      const arg = m[1]!;
      const line = src.slice(0, m.index).split("\n").length;
      const lit = /^(["'])([^"']+)\1$/.exec(arg) ?? /^`([^`$]+)`$/.exec(arg);
      if (lit) {
        used.push({ file: f, line, name: lit[2] ?? lit[1]! });
        continue;
      }
      const key = `${f} ${arg}`;
      for (const name of NOT_LITERAL[key]?.names ?? [])
        used.push({ file: f, line, name });
    }
  }
  return { used };
}

describe("busyAction names", () => {
  it("finds literal, built and passed-in names (the bell's Allow and Deny among them)", () => {
    const names = scan().used.map((u) => u.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "decide-allow",
        "decide-deny",
        "gate-end",
        "push-test",
        "check-edge-address",
      ]),
    );
  });

  it("each listed name is spelled in its file, so the list can't go stale", () => {
    const stale: string[] = [];
    for (const [key, v] of Object.entries(NOT_LITERAL)) {
      const file = key.split(" ")[0]!;
      const src = fs.readFileSync(path.join(PUBLIC, file), "utf-8");
      for (const n of v.names ?? []) {
        const spelled = n.startsWith("decide-")
          ? src.includes("`decide-${")
          : src.includes(`"${n}"`);
        if (!spelled) stale.push(`${file} ${n}`);
      }
    }
    expect(stale).toEqual([]);
  });

  it("every name a page uses is listed in busy-den.js", () => {
    const have = registered();
    const missing = scan()
      .used.filter((u) => !have.has(u.name))
      .map((u) => `${u.file}:${u.line} ${u.name}`);
    expect(missing).toEqual([]);
  });
});
