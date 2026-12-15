import { describe, expect, it } from "@jest/globals";
import {
  keepRunningAct,
  keepRunningShell,
} from "../../../src/settings/ui/settings-kit-keep.js";
import { AGENT_ROWS } from "../../../src/settings/ui/settings-rows-agents.js";

type Fn = (...a: unknown[]) => unknown;
type Kit = {
  kind: string;
  id: string;
  type?: string;
  value?: string;
  placeholder?: string;
  checked?: boolean;
  status?: string;
  rows?: Kit[];
  attrs?: Record<string, string>;
  html?: string;
  alert?: boolean;
};

const TOKEN = "sk-ant-oat01-secret";

type Api = (m: string, url: string) => unknown;

function ctxOf(over: Record<string, unknown> = {}, api?: Api) {
  const calls: unknown[][] = [];
  const call: Api =
    api ?? ((m) => Promise.resolve(m === "GET" ? {} : { ok: true }));
  return {
    calls,
    ctx: {
      data: {} as Record<string, unknown>,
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

const keepRow = { id: "agents.keep_running", label: "Keep", description: "d" };

describe("agents.keep_running as kit rows", () => {
  it("is wired to the kit hooks in the agents rows", () => {
    const row = AGENT_ROWS.find(
      (r: { id: string }) => r.id === "agents.keep_running",
    ) as unknown as { shell?: unknown; act?: unknown };
    expect(row.shell).toBe(keepRunningShell);
    expect(row.act).toBe(keepRunningAct);
  });

  it("draws an on/off switch with the current value and the token line", async () => {
    const { ctx } = ctxOf({
      data: {
        keep_running_after_logout: true,
        service_mode: "always",
        agent_signin: { configured: true, store: "Keychain" },
        agent_accounts: [],
      },
    });
    const rows = flat(await keepRunningShell(ctx, keepRow));
    const on = rows.find((r) => r.id === "agents.keep_running|on");
    expect(on).toMatchObject({ kind: "toggle", checked: true });
    expect(JSON.stringify(rows)).toContain("t:keep.tokenStore");
    expect(
      rows.some(
        (r) => r.attrs?.["data-den-act"] === "agents.keep_running|token",
      ),
    ).toBe(true);
  });

  it("the token field is a password box, empty even when a token is set", async () => {
    const { ctx } = ctxOf({
      data: {
        keep_running_after_logout: true,
        agent_signin: { configured: true, store: "Keychain", token: TOKEN },
        agent_accounts: [
          {
            runtime: "den-codex",
            name: "Codex",
            accounts: [{ id: "a", configured: true, token: TOKEN }],
          },
        ],
      },
    });
    const rows = flat(await keepRunningShell(ctx, keepRow));
    const fields = rows
      .filter((r) => r.kind === "form")
      .flatMap((f) => f.rows ?? [])
      .filter((r) => r.kind === "text");
    expect(fields.length).toBe(2);
    for (const f of fields) {
      expect(f.type).toBe("password");
      expect(f.value).toBe("");
      expect(f.placeholder).toBe("t:acct.setUnknown");
    }
    expect(JSON.stringify(rows)).not.toContain(TOKEN);
  });

  it("the token row asks for attention only when the token needs the person", async () => {
    const alertOf = async (signin: Record<string, unknown>) => {
      const { ctx } = ctxOf({
        data: {
          keep_running_after_logout: true,
          agent_signin: signin,
          agent_accounts: [],
        },
      });
      const rows = flat(await keepRunningShell(ctx, keepRow));
      return rows.find((r) => r.id === "agents.keep_running.token")?.alert;
    };
    expect(await alertOf({ configured: false, mode: "token" })).toBe(true);
    expect(
      await alertOf({ configured: true, store: "Keychain", mode: "token" }),
    ).toBe(false);
  });

  it("no token yet: no set placeholder", async () => {
    const { ctx } = ctxOf({
      data: {
        keep_running_after_logout: true,
        agent_signin: { configured: false, mode: "token" },
      },
    });
    const rows = flat(await keepRunningShell(ctx, keepRow));
    const field = rows.find((r) => r.kind === "form")!.rows![0]!;
    expect(field).toMatchObject({ type: "password", value: "" });
    expect(field.placeholder).toBeUndefined();
  });

  it("off hides the sign-in parts", async () => {
    const { ctx } = ctxOf({ data: { keep_running_after_logout: false } });
    const rows = flat(await keepRunningShell(ctx, keepRow));
    expect(rows.find((r) => r.id === "agents.keep_running|on")?.checked).toBe(
      false,
    );
    expect(rows.some((r) => r.kind === "form")).toBe(false);
  });

  it("a failed read shows the plain failed line", async () => {
    const { ctx } = ctxOf({ data: undefined });
    const rows = flat(await keepRunningShell(ctx, keepRow));
    expect(rows[0]!.status).toBe("t:set.ui.rowFailed");
  });

  it("switching applies through the keep-running API and redraws", async () => {
    const { ctx, calls } = ctxOf(
      { data: { keep_running_after_logout: false, service_mode: "always" } },
      () => Promise.resolve({ ok: true, applied: false, mode: "always" }),
    );
    const again = await keepRunningAct(
      "agents.keep_running|on",
      ctx,
      null,
      true,
    );
    expect(again).toBe(true);
    expect(calls[0]).toEqual([
      "POST",
      "/api/keep-running-after-logout",
      { on: true },
      { headers: { "x-busy": "1" } },
    ]);
    expect(ctx.data.keep_running_after_logout).toBe(true);
  });

  it("saves the sign-in token from its form", async () => {
    const { ctx, calls } = ctxOf(
      { data: { keep_running_after_logout: true } },
      () => Promise.resolve({ ok: true, signin: { configured: true } }),
    );
    const again = await keepRunningAct(
      "agents.keep_running|token|submit",
      ctx,
      formWith({ token: "sk-1" }),
    );
    expect(again).toBe(true);
    expect(calls[0]).toEqual([
      "POST",
      "/api/agents/signin-token",
      { token: "sk-1" },
      { headers: { "x-busy": "1" } },
    ]);
  });

  it("a failed token save never shows the server's text or the token", async () => {
    const { ctx } = ctxOf({ data: { keep_running_after_logout: true } }, () =>
      Promise.reject(new Error(`bad token ${TOKEN}`)),
    );
    const err = await keepRunningAct(
      "agents.keep_running|token|submit",
      ctx,
      formWith({ token: TOKEN }),
    ).catch((e: Error) => e);
    expect((err as Error).message).toBe("t:set.ui.saveFailed");
  });
});
