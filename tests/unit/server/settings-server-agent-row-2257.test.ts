import { describe, expect, it } from "@jest/globals";
import { drawServerAgent } from "../../../src/settings/ui/settings-ui-server-agent.js";
import { SERVER_ROWS } from "../../../src/settings/ui/settings-rows-server.js";

type Row = {
  kind?: string;
  id?: string;
  buttons?: {
    href?: string;
    primary?: boolean;
    attrs?: Record<string, string>;
  }[];
};
const sa = drawServerAgent as unknown as {
  shell: (ctx: unknown, row: unknown) => Promise<Row | null>;
};
const row = { id: "server.server_agent", label: "l", description: "d" };
const ctx = (answer: () => Promise<unknown>) => ({
  shell: { t: (k: string) => k, api: answer },
});
const stateOf = (r: Row | null) => r?.buttons?.[0]?.attrs?.["data-sa-state"];

describe("issue 2257: Settings › Updates, the server agent row", () => {
  it("is the first row of Updates", () => {
    const [first] = SERVER_ROWS.filter((r) => r.category === "updates");
    expect(first?.id).toBe("server.server_agent");
  });

  it.each(["none", "running", "stopped", "interrupted"])(
    "%s: one link to /server-agent carrying the state",
    async (state) => {
      const r = await sa.shell(
        ctx(async () => ({ state })),
        row,
      );
      expect(r?.kind).toBe("action");
      expect(r?.id).toBe("server.server_agent");
      expect(r?.buttons?.map((b) => b.href)).toEqual(["/server-agent"]);
      expect(stateOf(r)).toBe(state);
    },
  );

  it("none is the primary button: Start", async () => {
    const r = await sa.shell(
      ctx(async () => ({ state: "none" })),
      row,
    );
    expect(r?.buttons?.[0]?.primary).toBe(true);
    const on = await sa.shell(
      ctx(async () => ({ state: "running" })),
      row,
    );
    expect(on?.buttons?.[0]?.primary).toBeFalsy();
  });

  it.each([
    ["none", "set.ui.saNone", "set.ui.saStart"],
    ["running", "set.ui.saRunning", "set.ui.saOpen"],
    ["stopping", "set.ui.saRunning", "set.ui.saOpen"],
    ["stopped", "set.ui.saStopped", "set.ui.saOpen"],
    ["interrupted", "set.ui.saStopped", "set.ui.saOpen"],
  ])(
    "%s: the status and the button it shows",
    async (state, status, button) => {
      const g = globalThis as { window?: unknown };
      g.window = { denShell: { tr: (k: string) => k } };
      try {
        const r = (await sa.shell(
          ctx(async () => ({ state })),
          row,
        )) as { status?: string; buttons?: { label?: string }[] };
        expect(r.status).toBe(status);
        expect(r.buttons?.[0]?.label).toBe(button);
      } finally {
        delete g.window;
      }
    },
  );

  it("an invalid config: no call (it would answer 422), the link stays", async () => {
    let asked = 0;
    const g = globalThis as { document?: unknown };
    g.document = {
      querySelector: () => ({ dataset: { configInvalid: "1" } }),
    };
    try {
      const r = await sa.shell(
        ctx(async () => {
          asked++;
          return { state: "none" };
        }),
        row,
      );
      expect(asked).toBe(0);
      expect(r?.buttons?.map((b) => b.href)).toEqual(["/server-agent"]);
      expect(stateOf(r)).toBe("unknown");
    } finally {
      delete g.document;
    }
  });

  it("an unreadable state still links to the page", async () => {
    const r = await sa.shell(
      ctx(async () => {
        throw new Error("x");
      }),
      row,
    );
    expect(r?.buttons?.map((b) => b.href)).toEqual(["/server-agent"]);
    expect(stateOf(r)).toBe("unknown");
  });
});
