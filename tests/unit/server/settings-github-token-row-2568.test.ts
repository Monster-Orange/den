import { describe, expect, it } from "@jest/globals";
import { drawGithubToken } from "../../../src/settings/ui/settings-ui-github-token.js";
import * as fs from "fs";
import * as path from "path";
import * as vm from "vm";
import { enCatalog } from "./helpers/en-catalog.js";

function catalog(lang: string): Record<string, string> {
  const window: Record<string, unknown> = {};
  const ctx = vm.createContext({ window, Intl });
  vm.runInContext(
    fs.readFileSync(
      path.join(process.cwd(), "src/ui/server/public/i18n", `${lang}.js`),
      "utf-8",
    ),
    ctx,
  );
  return (window.denMessages as Record<string, Record<string, string>>)[lang]!;
}

const TOKEN = "fake-gh-token-row-2568-cccccccccccccccc";
const row = { id: "cli.github_token", label: "l", description: "d" };

function ctxWith(view: { set: boolean; saved: boolean }) {
  const calls: unknown[][] = [];
  const ctx = {
    data: { github_token: view },
    shell: {
      busyAction: (_k: string, run: (h: object) => unknown) => run({}),
      api: async (...a: unknown[]) => {
        calls.push(a.slice(0, 3));
        return { ok: true, github_token: { set: true, saved: true } };
      },
    },
  };
  return { ctx, calls };
}

const field = (value: string) => ({
  tagName: "FORM",
  querySelector: (q: string) => (q.includes("token") ? { value } : null),
});

describe("issue 2568: the Settings row", () => {
  it("is an empty password field, with no remove until Den saved one", () => {
    const f = drawGithubToken.shell(ctxWith({ set: false, saved: false }).ctx, row);
    expect(f.rows[0]).toMatchObject({ type: "password", value: "" });
    expect(f.attrs["data-gh-state"]).toBe("unset");
    expect(f).not.toHaveProperty("aside");
  });

  it("offers remove for a token Den saved, not for another source", () => {
    expect(
      drawGithubToken.shell(ctxWith({ set: true, saved: true }).ctx, row),
    ).toHaveProperty("aside.action", "cli.github_token|remove");
    expect(
      drawGithubToken.shell(ctxWith({ set: true, saved: false }).ctx, row),
    ).not.toHaveProperty("aside");
  });

  it("posts the typed token and keeps only set or not set", async () => {
    const { ctx, calls } = ctxWith({ set: false, saved: false });
    expect(
      await drawGithubToken.act("cli.github_token|token", ctx, field(TOKEN)),
    ).toBe(true);
    expect(calls).toEqual([
      ["POST", "/api/secrets/github-token", { token: TOKEN }],
    ]);
    expect(JSON.stringify(ctx.data)).not.toContain(TOKEN);
  });
});

describe("issue 2568: a failed save says what happened", () => {
  const en = enCatalog();
  const apiError = (code: string, status: number) =>
    Object.assign(new Error(`POST /api/secrets/github-token failed (${status})`), {
      code,
      status,
    });
  const failing = (run: () => Promise<unknown>) => {
    const { ctx } = ctxWith({ set: false, saved: false });
    ctx.shell.api = run as typeof ctx.shell.api;
    return drawGithubToken.act(
      "cli.github_token|token",
      ctx,
      field(TOKEN),
    ) as Promise<unknown>;
  };

  it.each([
    ["not_saved", 500, "gh.err.write"],
    ["bad_token", 400, "gh.err.token"],
    ["person_only", 403, "gh.err.person"],
    ["http_502", 502, "gh.err.other"],
    ["network", 0, "gh.err.other"],
  ])("%s", async (code, status, key) => {
    await expect(
      failing(async () => {
        throw apiError(code as string, status as number);
      }),
    ).rejects.toMatchObject({ message: en[key as string] });
    expect(en[key as string]).toBeTruthy();
    expect(en[key as string]).not.toMatch(/\/api\/|\(\d{3}\)/);
  });

  it("an answer that says no is told the same way", async () => {
    await expect(
      failing(async () => ({ ok: false, code: "not_saved" })),
    ).rejects.toMatchObject({ message: en["gh.err.write"] });
  });

  it.each(["en", "es", "ja"])("%s has the four messages", (lang) => {
    for (const k of ["write", "token", "person", "other"])
      expect(catalog(lang)[`gh.err.${k}`]).toBeTruthy();
  });
});
