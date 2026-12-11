import { describe, expect, it } from "@jest/globals";
import {
  serviceExecAction,
  type ServiceExecDeps,
} from "../../../src/approvals/held-service-exec.js";
import { criticalWhy } from "../../../src/approvals/approval-policy.js";
import type { ExecOutcome } from "../../../src/projects/stacks/exec.js";
import type { StackContext } from "../../../src/projects/stacks/runtime.js";
import type { StackConfig } from "../../../src/projects/stacks/types.js";

const stack = { name: "shop" } as StackConfig;
const ctx = {
  stacks: { shop: stack },
  workspace: "main",
} as unknown as StackContext;

function fakes(refuse?: string) {
  const ran: { service: string; argv: readonly string[]; seconds: number }[] =
    [];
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
      return ctx;
    },
    assertExecable: () => {
      if (refuse) throw new Error(refuse);
    },
    exec: (_c, _s, service, argv, seconds) => {
      ran.push({ service, argv, seconds });
      return out;
    },
  };
  return { deps, ran, asked };
}

const ARGV = ["python", "reset.py", "--user", "a; $(b)"];

describe("service_exec as a held action", () => {
  it("the check puts the stack, the service and the exact argv on the Allow, and always asks for the secrets area", async () => {
    const f = fakes();
    const c = await serviceExecAction(f.deps).check({
      stack: "shop",
      service: "web",
      argv: ARGV,
    });
    if (!c.ok) throw new Error(c.error);
    expect(c.areas).toEqual(["secrets"]);
    expect(c.args).toEqual({ stack: "shop", service: "web", argv: ARGV });
    expect(c.params).toEqual({
      stack: "shop",
      service: "web",
      argv: JSON.stringify(ARGV),
    });
    const shown = JSON.stringify(c.details);
    expect(shown).toContain("shop");
    expect(shown).toContain("web");
    expect(shown).toContain(JSON.stringify(JSON.stringify(ARGV)).slice(1, -1));
    expect(c.detailKeys?.map((k) => k?.key)).toEqual([
      "ap.det.service_exec.what",
      "ap.det.service_exec.argv",
      "ap.det.service_exec.reports",
    ]);
  });

  it("whatever the policy: the static risk is critical, in the secrets area, in every install mode", () => {
    for (const mode of ["strict", "personal"] as const)
      expect(criticalWhy("service_exec", false, [], mode)).toContain("secrets");
  });

  it("refuses at ask time: no stack, a stack not this Den's, a stopped service, an empty argv, a bad timeout", async () => {
    const f = fakes();
    const a = serviceExecAction(f.deps);
    const bad = async (args: Record<string, unknown>) => {
      const c = await a.check(args);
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
    expect(
      await stopped.check({ stack: "shop", service: "web", argv: ARGV }),
    ).toEqual({ ok: false, error: "refused: web" });
    expect(f.ran).toEqual([]);
  });

  it("the run passes the stored argv through untouched and answers the exit code and the capped output", async () => {
    const f = fakes();
    const a = serviceExecAction(f.deps);
    const c = await a.check({
      stack: "shop",
      service: "web",
      argv: ARGV,
      timeout: 30,
      workspace: "ws-a",
    });
    if (!c.ok) throw new Error(c.error);
    expect(f.asked).toEqual(["ws-a"]);
    const r = await a.run({ ...c.args });
    expect(f.ran).toEqual([{ service: "web", argv: ARGV, seconds: 30 }]);
    expect(r).toEqual({
      ok: false,
      exitCode: 3,
      stdout: "out",
      stderr: "err",
      truncated: { stdout: false, stderr: true },
    });
  });

  it("the run checks again: a stack that stopped, or changed hands, while the Allow waited runs nothing", async () => {
    const f = fakes("refused: web");
    const r = await serviceExecAction(f.deps).run({
      stack: "shop",
      service: "web",
      argv: ARGV,
    });
    expect(r).toEqual({ ok: false, error: "refused: web" });
    expect(f.ran).toEqual([]);
  });
});
