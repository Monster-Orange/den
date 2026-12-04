import { describe, expect, it } from "@jest/globals";
import {
  quietCtx,
  submitRow,
} from "../../../src/settings/ui/settings-common.js";

type Fn = (...a: unknown[]) => unknown;
type Opts = Record<string, unknown>;

function shellWith() {
  const seen: { kind: string; opts: Opts }[] = [];
  const toasts: unknown[] = [];
  const shell = {
    t: (k: string) => `t:${k}`,
    toast: (x: unknown) => toasts.push(x),
    api: async (_m: string, _p: string, b: unknown) => ({
      ok: true,
      ...(b as object),
    }),
    busyAction: async (kind: string, run: Fn, opts: Opts = {}) => {
      seen.push({ kind, opts });
      return run({ "x-busy": kind });
    },
  };
  return { shell, seen, toasts };
}

const formOf = (act?: string) => ({ dataset: act ? { denAct: act } : {} });

describe("Settings pop-up: a kit form saves through its row's act", () => {
  it("a form with no act posts the native way", async () => {
    const { shell } = shellWith();
    const ctx = { data: {}, shell };
    expect(await submitRow(formOf(), null, [], () => null, ctx)).toBe(false);
    expect(
      await submitRow(formOf("x.y"), null, [{ id: "x.y" }], () => null, ctx),
    ).toBe(false);
  });

  it("calls the act with <data-den-act>|submit, the submitter, and a quiet ctx", async () => {
    const { shell } = shellWith();
    const ctx = { data: {}, shell, workspace: "pay" };
    const got: unknown[][] = [];
    const act = async (...a: unknown[]) => {
      got.push(a);
      return true;
    };
    const sub = { tagName: "BUTTON" };
    const rows = [{ id: "agents.hub" }];
    const res = await submitRow(
      formOf("agents.hub|addr"),
      sub,
      rows,
      (r: { id: string } | undefined) => (r?.id === "agents.hub" ? act : null),
      ctx,
    );
    expect(res).toEqual({ redraw: true });
    expect(got[0]![0]).toBe("agents.hub|addr|submit");
    expect(got[0]![2]).toBe(sub);
    const q = got[0]![1] as typeof ctx;
    expect(q).not.toBe(ctx);
    expect(q.workspace).toBe("pay");
    expect(q.data).toBe(ctx.data);
  });

  it("passes an act's answer through, and false says nothing more", async () => {
    const { shell } = shellWith();
    const ctx = { data: {}, shell };
    const run = (v: unknown) =>
      submitRow(formOf("a.b"), null, [{ id: "a.b" }], () => async () => v, ctx);
    expect(await run({ said: "Saved: x", redraw: true })).toEqual({
      said: "Saved: x",
      redraw: true,
    });
    expect(await run(false)).toBeUndefined();
  });

  it("a failed act rejects with an Error, its words kept", async () => {
    const { shell } = shellWith();
    const ctx = { data: {}, shell };
    const run = (e: unknown) =>
      submitRow(
        formOf("a.b"),
        null,
        [{ id: "a.b" }],
        () => async () => {
          throw e;
        },
        ctx,
      );
    await expect(run(new Error("Nothing answered."))).rejects.toThrow(
      "Nothing answered.",
    );
    const err = await run({ message: "plain words" }).catch((x: unknown) => x);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe("plain words");
  });
});

describe("Settings pop-up: the quiet ctx a form's act runs with", () => {
  it("busy writes fail inline, with no success toast and no dots on the form's button", async () => {
    const { shell, seen } = shellWith();
    const q = quietCtx({ data: {}, shell });
    const button = { tagName: "BUTTON" };
    await q.shell.busyAction("save", async () => 1, { button, vars: { a: 1 } });
    expect(seen[0]!.kind).toBe("save");
    expect(seen[0]!.opts).toMatchObject({
      inlineError: true,
      quietFail: true,
      toastFast: false,
      vars: { a: 1 },
    });
    expect(seen[0]!.opts.button).not.toBe(button);
  });

  it("toasts are off", () => {
    const { shell, toasts } = shellWith();
    quietCtx({ data: {}, shell }).shell.toast("hi");
    expect(toasts).toEqual([]);
  });

  it("post saves through the quiet busy write and keeps the answer", async () => {
    const { shell, seen } = shellWith();
    const ctx = { data: {} as Record<string, unknown>, shell };
    const q = quietCtx(ctx);
    expect(await q.post({ embed: { origins: ["https://a"] } })).toBe(true);
    expect(seen[0]!.opts).toMatchObject({ quietFail: true });
    expect(ctx.data.embed).toEqual({ origins: ["https://a"] });
  });
});
