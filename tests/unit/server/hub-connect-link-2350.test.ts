import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { fillStartForm } from "../../../src/ui/server/public/agent-start.js";
import {
  CONNECT_HUB_HREF,
  hubNoteHtml,
} from "../../../src/ui/server/public/persona-model.js";

const PUBLIC = path.resolve(__dirname, "../../../src/ui/server/public");
const t = (key: string) => key;
const esc = (s: unknown) => String(s);
const NO_HUB = { personas: [], personasNote: "personas_connect_hub" };

function el() {
  return {
    innerHTML: "",
    textContent: "",
    hidden: true,
    disabled: false,
    value: "",
    dataset: {} as Record<string, string>,
    options: [] as { value: string; disabled?: boolean }[],
    addEventListener: () => undefined,
  };
}

function startNote(data: Record<string, unknown>) {
  const parts: Record<string, ReturnType<typeof el>> = {
    'select[name="persona"]': el(),
    'select[name="runtime"]': el(),
    "[data-persona-help]": el(),
    "[data-hub-personas]": el(),
    "[data-runtime-ready]": el(),
    'button[type="submit"]': el(),
  };
  fillStartForm(
    {
      querySelector: (s: string) => parts[s] ?? null,
      addEventListener: () => undefined,
    },
    {
      runtimes: [{ id: "den-claude", default: true, available: true }],
      ...data,
    },
    t,
  );
  return parts["[data-hub-personas]"];
}

describe("2350: Connect a Hub links to the Hub pane of Settings", () => {
  it("the start form's note is a link to the pane, under the connect key", () => {
    const note = startNote(NO_HUB);
    expect(note.hidden).toBe(false);
    expect(note.innerHTML).toContain(`href="${CONNECT_HUB_HREF}"`);
    expect(note.innerHTML).toContain("pe.connectHub");
    expect(CONNECT_HUB_HREF).toBe("/settings#agents.hub");
  });

  it("the Personas pane's note is the same link", () => {
    expect(hubNoteHtml(NO_HUB, t, esc)).toContain(`href="${CONNECT_HUB_HREF}"`);
    expect(hubNoteHtml(NO_HUB, t, esc)).toContain("pe.connectHub");
  });

  it("with a Hub linked, the note is the plain one and links nowhere", () => {
    const note = startNote({ personas: [{ id: "x", origin: "local" }] });
    expect(note.innerHTML).toContain("pe.noHub");
    expect(note.innerHTML).not.toContain("href=");
  });

  it("no other page builds the connect note by hand", () => {
    const users = fs
      .readdirSync(PUBLIC)
      .filter((f) => f.endsWith(".js"))
      .filter((f) =>
        fs
          .readFileSync(path.join(PUBLIC, f), "utf-8")
          .includes("pe.connectHub"),
      );
    expect(users).toEqual(["persona-model.js"]);
  });
});
