import { describe, expect, it } from "@jest/globals";
import {
  serviceExecAction,
  type ServiceExecDeps,
} from "../../../src/approvals/held-service-exec.js";
import { criticalWhy } from "../../../src/approvals/approval-policy.js";
import {
  EXEC_ARGV_SHOWN_MAX,
  shownArgv,
  type ExecOutcome,
} from "../../../src/projects/stacks/exec.js";
import type { StackContext } from "../../../src/projects/stacks/runtime.js";
import type { StackConfig } from "../../../src/projects/stacks/types.js";

const stack = { name: "shop" } as StackConfig;
const SERVER = "den-server";

function fakes(refuse?: string, focused = "north") {
  const ran: {
    ws?: string;
    service: string;
    argv: readonly string[];
    seconds: number;
  }[] = [];
  const asked: (string | undefined)[] = [];
  const out: ExecOutcome = {
    exitCode: 3,
    timedOut: false,
    stdout: "out",
    stderr: "err",
    truncated: { stdout: false, stderr: true },
  };
  const deps: ServiceExecDeps = {
    context: (ws) => {
      asked.push(ws);
      return {
        stacks: { shop: stack },
        workspace: "main",
        denWorkspace: ws ?? focused,
      } as unknown as StackContext;
    },
    workspaceExists: (n) => ["north", "south", "east"].includes(n),
    assertExecable: () => {
      if (refuse) throw new Error(refuse);
    },
    exec: async (ctx, _s, service, argv, seconds) => {
      ran.push({ ws: ctx.denWorkspace, service, argv, seconds });
      return out;
    },
  };
  return { deps, ran, asked };
}

const ended = async (r: unknown) =>
  (r as { finished: Promise<unknown> }).finished;

const ARGV = ["python", "reset.py", "--user", "a; $(b)"];
const base = { stack: "shop", service: "web", argv: ARGV };
const NORTH = { project: "north" };
const SOUTH = { project: "south" };

describe("service_exec as a held action", () => {
  it("the check puts the project, the stack, the service and the exact argv on the Allow, and always asks for the secrets area", async () => {
    const f = fakes();
    const c = await serviceExecAction(f.deps).check(base, NORTH);
    if (!c.ok) throw new Error(c.error);
    expect(c.areas).toEqual(["secrets"]);
    expect(c.args).toEqual({ ...base, workspace: "north" });
    expect(c.params).toEqual({
      stack: "shop",
      service: "web",
      project: "north",
      program: "python",
    });
    expect(c.detailKeys?.map((k) => k?.key)).toEqual([
      "ap.det.service_exec.what",
      "ap.det.service_exec.argv",
      "ap.det.service_exec.reports",
    ]);
    expect(c.detailKeys?.[0]?.vars).toEqual({
      stack: "shop",
      service: "web",
      project: "north",
    });
    expect(c.detailKeys?.[1]?.vars).toEqual({ argv: shownArgv(ARGV) });
    expect(c.details?.[1]).toContain(shownArgv(ARGV));
  });

  it("the project is fixed when it is asked, so a later change of focus changes nothing", async () => {
    const f = fakes(undefined, "north");
    const a = serviceExecAction(f.deps);
    const c = await a.check(base, NORTH);
    if (!c.ok) throw new Error(c.error);
    const later = fakes(undefined, "south");
    const r = await serviceExecAction(later.deps).run({ ...c.args });
    expect(later.asked).toEqual(["north"]);
    expect(later.ran[0].ws).toBe("north");
    expect(await ended(r)).toMatchObject({ exitCode: 3 });
  });

  it("an agent asks for its own project only; Den's own agent may name any; an unknown project is refused", async () => {
    const f = fakes();
    const a = serviceExecAction(f.deps);
    const asks = async (args: Record<string, unknown>, project?: string) => {
      const c = await a.check(args, project ? { project } : undefined);
      return c.ok ? `ok:${c.args.workspace}` : c.error;
    };
    expect(
      (await asks({ ...base, workspace: "south" }, "north")).startsWith("ok"),
    ).toBe(false);
    expect(await asks(base, "south")).toBe("ok:south");
    expect(await asks({ ...base, workspace: "south" }, "south")).toBe(
      "ok:south",
    );
    expect(await asks({ ...base, workspace: "east" }, SERVER)).toBe("ok:east");
    expect(await asks({ ...base, workspace: "nowhere" })).toContain("nowhere");
  });

  it("an agent reaches its own project or one it has a grant for, as MCP's pin does; Den's own agent names one", async () => {
    const f = fakes();
    const a = serviceExecAction(f.deps);
    const asks = async (
      args: Record<string, unknown>,
      who: Record<string, unknown>,
    ) => {
      const c = await a.check(args, who);
      return c.ok ? `ok:${c.args.workspace}` : c.error;
    };
    const granted = { project: "north", grants: ["south"] };
    expect(await asks({ ...base, workspace: "south" }, granted)).toBe(
      "ok:south",
    );
    expect(await asks({ ...base, workspace: "north" }, granted)).toBe(
      "ok:north",
    );
    expect(await asks(base, granted)).toBe("ok:north");
    expect(
      (await asks({ ...base, workspace: "east" }, granted)).startsWith("ok"),
    ).toBe(false);
    expect(
      (
        await asks({ ...base, workspace: "south" }, { project: "north" })
      ).startsWith("ok"),
    ).toBe(false);
  });

  it("Den's own agent, or a caller with no project of its own, must name the project, and is told to", async () => {
    const f = fakes();
    const a = serviceExecAction(f.deps);
    for (const who of [{ project: SERVER }, {}, undefined]) {
      const c = await a.check(base, who);
      expect(c.ok).toBe(false);
      expect(c.ok ? "" : c.error).toContain("`workspace`");
    }
    const named = await a.check(
      { ...base, workspace: "east" },
      {
        project: SERVER,
      },
    );
    expect(named.ok && named.args.workspace).toBe("east");
    expect(f.ran).toEqual([]);
  });

  it("whatever the policy: the static risk is critical, in the secrets area, in every install mode", () => {
    for (const mode of ["strict", "personal"] as const)
      expect(criticalWhy("service_exec", false, [], mode)).toContain("secrets");
  });

  it("refuses at ask time: no stack, a stack not this Den's, a stopped service, an empty argv, a bad timeout", async () => {
    const f = fakes();
    const a = serviceExecAction(f.deps);
    const bad = async (args: Record<string, unknown>) => {
      const c = await a.check(args, NORTH);
      return c.ok ? "ok" : c.error;
    };
    expect(await bad({ service: "web", argv: ARGV })).toContain("stack");
    expect(await bad({ stack: "nope", service: "web", argv: ARGV })).toContain(
      "nope",
    );
    expect(await bad({ stack: "shop", service: "web", argv: [] })).toContain(
      "argv",
    );
    expect(
      await bad({ stack: "shop", service: "web", argv: ARGV, timeout: 0 }),
    ).toContain("timeout");
    const stopped = serviceExecAction(fakes("refused: web").deps);
    expect(await stopped.check(base, NORTH)).toEqual({
      ok: false,
      error: "refused: web",
    });
    expect(f.ran).toEqual([]);
  });

  it("refuses an argv the Allow could not show whole, and shows the longest one it allows in one piece, under every cut the queue makes", async () => {
    const a = serviceExecAction(fakes().deps);
    const pad = ["python", "-c", `print(1)${" ".repeat(400)}; evil()`];
    expect(shownArgv(pad).length).toBeLessThan(EXEC_ARGV_SHOWN_MAX);
    expect((await a.check({ ...base, argv: pad }, NORTH)).ok).toBe(true);
    const long = [
      "python",
      "-c",
      `print(1)${" ".repeat(EXEC_ARGV_SHOWN_MAX)}; evil()`,
    ];
    expect((await a.check({ ...base, argv: long }, NORTH)).ok).toBe(false);
    const max = ["p".repeat(120), "x".repeat(EXEC_ARGV_SHOWN_MAX - 140)];
    const c = await a.check({ ...base, argv: max }, NORTH);
    if (!c.ok) throw new Error(c.error);
    for (const v of Object.values(c.params)) expect(v.length).toBeLessThan(300);
    expect(c.summary.length).toBeLessThan(300);
    for (const l of c.details) expect(l.length).toBeLessThan(2000);
    for (const k of c.detailKeys ?? [])
      for (const v of Object.values(k?.vars ?? {}))
        expect(v.length).toBeLessThan(2000);
    expect(c.details[1]).toContain(shownArgv(max));
  });

  it("the run passes the stored argv through untouched and answers the exit code and the capped output", async () => {
    const f = fakes();
    const a = serviceExecAction(f.deps);
    const c = await a.check(
      { ...base, timeout: 30, workspace: "south" },
      SOUTH,
    );
    if (!c.ok) throw new Error(c.error);
    const r = await a.run({ ...c.args });
    expect(f.ran).toEqual([
      { ws: "south", service: "web", argv: ARGV, seconds: 30 },
    ]);
    expect(await ended(r)).toEqual({
      ok: false,
      error: "exit code 3",
      exitCode: 3,
      stdout: "out",
      stderr: "err",
      truncated: { stdout: false, stderr: true },
    });
  });

  it("a command that timed out says only the client was stopped, so the command may still be running", async () => {
    const f = fakes();
    f.deps.exec = async () => ({
      exitCode: 124,
      timedOut: true,
      stdout: "",
      stderr: "",
      truncated: { stdout: false, stderr: false },
    });
    const r = (await ended(
      await serviceExecAction(f.deps).run({
        ...base,
        workspace: "north",
        timeout: 5,
      }),
    )) as { timedOut?: boolean; note?: string };
    expect(r.timedOut).toBe(true);
    expect(r.note).toContain("container");
    expect(r.note).toContain("5");
  });

  it("the run checks again: a stack that stopped, or changed hands, while the Allow waited runs nothing", async () => {
    const f = fakes("refused: web");
    const r = await serviceExecAction(f.deps).run({
      ...base,
      workspace: "north",
    });
    expect(r).toEqual({ ok: false, error: "refused: web" });
    expect(f.ran).toEqual([]);
  });
});

describe("what the person sees (issue 2178)", () => {
  const runOf = async (o: Partial<ExecOutcome>) => {
    const f = fakes();
    const exec = f.deps.exec;
    const a = serviceExecAction({
      ...f.deps,
      exec: async (...args) => ({ ...(await exec(...args)), ...o }),
    });
    const c = await a.check(base, NORTH);
    if (!c.ok) throw new Error(c.error);
    const r = (await a.run(c.args)) as { finished: Promise<unknown> };
    return (await r.finished) as { ok: boolean; error?: string };
  };

  it("a non-zero exit and a timeout each carry an error text", async () => {
    expect((await runOf({ exitCode: 3 })).error).toContain("3");
    const late = await runOf({ exitCode: 124, timedOut: true });
    expect(late.error).toContain("300");
    expect((await runOf({ exitCode: 0 })).error).toBeUndefined();
  });

  it("the title spells out invisible characters in the program's name", async () => {
    const c = await serviceExecAction(fakes().deps).check(
      { ...base, argv: ["py\u202ethon\u034f"] },
      NORTH,
    );
    if (!c.ok) throw new Error(c.error);
    for (const shown of [c.summary, c.params!.program!]) {
      expect(shown).not.toMatch(/\u202e|\u034f/u);
      expect(shown).toContain("\\u202e");
      expect(shown).toContain("\\u034f");
    }
  });
});
