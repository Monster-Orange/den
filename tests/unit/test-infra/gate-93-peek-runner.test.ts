import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as path from "path";

function run<T>(body: string): T {
  const js = `
    const g = await import("./gate/93.mjs");
    console.log(JSON.stringify(await (async () => { ${body} })()));
  `;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
    cwd: path.resolve(__dirname, "../../.."),
    encoding: "utf8",
    timeout: 60_000,
  });
  if (!r.stdout) throw new Error(r.stderr);
  return JSON.parse(r.stdout) as T;
}

const LINK = "/agents?project=default&agent=a-long";

const shown = (heading: string) =>
  run<boolean>(`
    const found = (name) => ({ waitFor: async () => { if (name !== ${JSON.stringify(heading)}) throw new Error("none"); } });
    const p = { url: () => "http://d/services", getByRole: () => ({ getByRole: (_r, o) => found(o.name) }) };
    return g.shownPeek(p, ${JSON.stringify(LINK)});
  `);

const oks = (opened: boolean, page: boolean) =>
  run<boolean>(`
    const one = { opened: ${opened}, page: ${page} };
    const rows = g.expect([{ cell: { browser: "c", width: 1 }, result: { click: { long: one, short: one } } }]);
    return rows[0].ok;
  `);

describe("gate 93: a bell row opens Peek for its agent", () => {
  it("passes on a Peek titled with the row's agent", () => {
    expect(shown("a-long")).toBe(true);
  });

  it("another agent's window does not count", () => {
    expect(shown("a-short")).toBe(false);
  });

  it("needs both: Peek from the row, and 'Open in Agents' reaching the page", () => {
    expect([oks(true, true), oks(true, false), oks(false, true)]).toEqual([
      true,
      false,
      false,
    ]);
  });

  it("a control that opens Peek did not leave the row shut", () => {
    const stayed = (peeks: number) =>
      run<boolean>(`
        const p = { url: () => "http://d/services", locator: () => ({ count: async () => ${peeks} }) };
        return g.stayedPut(p, 100);
      `);
    expect([stayed(0), stayed(1)]).toEqual([true, false]);
  });
});
