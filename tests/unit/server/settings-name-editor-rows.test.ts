import { describe, expect, it, jest } from "@jest/globals";
import {
  editorAct,
  editorShell,
} from "../../../src/settings/ui/settings-kit-editor.js";
import { renderProjectName } from "../../../src/settings/ui/settings-ui-projects.js";

type Fn = (...a: unknown[]) => unknown;
type Hooked = Fn & { shell: Fn; act: Fn };
type Kit = {
  kind: string;
  id: string;
  value?: string;
  checked?: boolean;
  status?: string;
  options?: { value: string; label: string; hint?: string }[];
  rows?: Kit[];
  attrs?: Record<string, string>;
  html?: string;
};

const SERVER = 'project "payments" does not exist';

type Api = (m: string, url: string) => unknown;

function ctxOf(over: Record<string, unknown> = {}, api?: Api) {
  const calls: unknown[][] = [];
  const call: Api =
    api ?? ((m) => Promise.resolve(m === "GET" ? {} : { ok: true }));
  return {
    calls,
    ctx: {
      workspace: "payments",
      data: {},
      shell: {
        t: (k: string) => `t:${k}`,
        api: (...a: unknown[]) => {
          calls.push(a);
          return call(String(a[0]), String(a[1]));
        },
        busyAction: (_k: string, run: Fn) => run({ "x-busy": "1" }),
        configInvalid: () => false,
      },
      ...over,
    },
  };
}

const flat = (x: unknown): Kit[] => (Array.isArray(x) ? x : [x]) as Kit[];
const formWith = (fields: Record<string, string>) => ({
  tagName: "FORM",
  querySelector: (sel: string) => {
    const m = /name="([^"]+)"/.exec(sel);
    return m && m[1]! in fields ? { value: fields[m[1]!] } : null;
  },
});

const nameRow = { id: "workspace.name", label: "Name", description: "d" };
const edRow = { id: "workspace.editor", label: "IDE", description: "d" };

describe("workspace.name as kit rows", () => {
  const hooked = renderProjectName as unknown as Hooked;

  it("draws a name form with the current name and Save name", async () => {
    const { ctx } = ctxOf({}, () =>
      Promise.resolve({ workspaces: { payments: { name: "Payments" } } }),
    );
    const rows = flat(await hooked.shell(ctx, nameRow));
    const form = rows.find((r) => r.kind === "form")!;
    expect(form.attrs?.["data-den-act"]).toBe("workspace.name");
    expect(form.rows?.[0]?.value).toBe("Payments");
    expect(JSON.stringify(form)).toContain("t:pname.save");
  });

  it("Hub-linked: shows Hub's name and Rename, no local form", async () => {
    const { ctx } = ctxOf({}, (_m: string, url: string) =>
      Promise.resolve(
        url === "/api/workspaces"
          ? { workspaces: { payments: { hub_project: { name: "Pay Hub" } } } }
          : {},
      ),
    );
    const rows = flat(await hooked.shell(ctx, nameRow));
    expect(JSON.stringify(rows)).toContain("Pay Hub");
    expect(JSON.stringify(rows)).toContain("workspace.name|rename");
    expect(rows.some((r) => r.kind === "form")).toBe(false);
  });

  it("a failed read shows a plain line, never the server's text", async () => {
    const { ctx } = ctxOf({}, () => Promise.reject(new Error(SERVER)));
    const rows = flat(await hooked.shell(ctx, nameRow));
    expect(JSON.stringify(rows)).not.toContain(SERVER);
    expect(rows[0]!.status).toBeTruthy();
  });

  it("Save name renames through the API and redraws", async () => {
    const { ctx, calls } = ctxOf({}, (m: string) =>
      Promise.resolve(
        m === "GET"
          ? { workspaces: { payments: { name: "Payments" } } }
          : { ok: true },
      ),
    );
    const again = await hooked.act(
      "workspace.name|submit",
      ctx,
      formWith({ name: "Billing" }),
    );
    expect(again).toBe(true);
    const post = calls.find((c) => c[0] === "POST")!;
    expect(post.slice(0, 3)).toEqual([
      "POST",
      "/api/workspaces/rename",
      { oldName: "payments", newName: "Billing" },
    ]);
  });
});

describe("workspace.name: a failed save rejects", () => {
  const hooked = renderProjectName as unknown as Hooked;

  it("a refused rename rejects with Den's words", async () => {
    const { ctx } = ctxOf({}, (m: string) =>
      m === "GET"
        ? Promise.resolve({ workspaces: { payments: { name: "Payments" } } })
        : Promise.reject(new Error("That name is taken.")),
    );
    await expect(
      hooked.act("workspace.name|submit", ctx, formWith({ name: "Billing" })),
    ).rejects.toThrow("That name is taken.");
  });

  it("a failed read rejects with a plain line, never the server's text", async () => {
    const { ctx } = ctxOf({}, () => Promise.reject(new Error(SERVER)));
    const err = await Promise.resolve(
      hooked.act("workspace.name|submit", ctx, formWith({ name: "Billing" })),
    ).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).not.toContain(SERVER);
    expect((err as Error).message).toBe("t:set.ui.rowFailed");
  });
});

describe("workspace.editor as kit rows", () => {
  const editors = [
    { key: "code", name: "VS Code", available: true },
    { key: "vim", name: "vim", available: true, terminal: true },
    { key: "zed", name: "Zed", available: false },
  ];

  it("draws radios with the project's editor chosen, terminal ones tagged", async () => {
    const { ctx } = ctxOf({
      data: { editors, editor: "code" },
      wsSettings: { editor: "vim" },
    });
    const r = flat(await editorShell(ctx, edRow))[0]!;
    expect(r.kind).toBe("picker");
    expect(r.value).toBe("vim");
    expect(r.options?.map((o) => o.value)).toEqual(["", "code", "vim"]);
    expect(r.options?.[0]).toMatchObject({
      label: "t:set.ui.default",
      hint: "VS Code",
    });
    expect(r.options?.[2]?.hint).toBe("t:set.ui.terminalTag");
  });

  it("saves with saveWorkspace and redraws", async () => {
    const saveWorkspace = jest.fn(() => Promise.resolve(true));
    const { ctx } = ctxOf({ data: { editors }, saveWorkspace });
    expect(await editorAct("workspace.editor|editor", ctx, null, "code")).toBe(
      true,
    );
    expect(saveWorkspace).toHaveBeenCalledWith({ editor: "code" });
    expect(await editorAct("workspace.editor|editor", ctx, null, "")).toBe(
      true,
    );
    expect(saveWorkspace).toHaveBeenLastCalledWith({ editor: null });
  });
});
