import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as path from "path";

type Row = { text: string; peek: boolean; link?: string };

function hits(lang: string, rows: Row[]): string[] {
  const js = `
    const { openHits } = await import("./gate/93.mjs");
    console.log(JSON.stringify(openHits(${JSON.stringify(lang)}, ${JSON.stringify(rows)})));
  `;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
    cwd: path.resolve(__dirname, "../../.."),
    encoding: "utf8",
    timeout: 60_000,
  });
  if (!r.stdout) throw new Error(r.stderr);
  return JSON.parse(r.stdout) as string[];
}

const LINK: Record<string, string> = {
  en: "Open in Agents",
  es: "Abrir en Agentes",
  ja: "エージェントで開く",
};

describe("gate 93: no element named Open in a bell row", () => {
  it.each(Object.keys(LINK))(
    "%s: the link to Agents on a row that opens Peek is allowed",
    (l) => {
      const link = LINK[l];
      expect(hits(l, [{ text: `q? ${link}`, peek: true, link }])).toEqual([]);
    },
  );

  it("the same link on a row that doesn't open Peek still counts", () => {
    const link = LINK.en;
    expect(hits("en", [{ text: `q ${link}`, peek: false, link }])).toHaveLength(
      1,
    );
  });

  it("a bare Open, or other words on the link, still count", () => {
    const rows = [
      { text: "q Open", peek: true, link: "Open" },
      { text: "q Open in Hub", peek: true, link: "Open in Hub" },
      { text: "Open Open in Agents", peek: true, link: LINK.en },
    ];
    expect(hits("en", rows)).toHaveLength(3);
  });
});
