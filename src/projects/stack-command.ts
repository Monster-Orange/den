import chalk from "chalk";
import { assertNotAdopted } from "../edge/adopted-guard.js";
import { routeUrl } from "../edge/render.js";
import { edgeUp } from "../edge/runtime.js";
import { releaseStackByName } from "./stacks/claims.js";
import { getSecretsProvider } from "../secrets/stores/index.js";
import type { SecretsProvider } from "../secrets/stores/types.js";
import { projectName, startOrder } from "./stacks/render.js";
import {
  type StackContext,
  resolveStackSecretEnv,
  stackDown,
  stackRestart,
  stackHealth,
  stackLogs,
  stackPs,
  stackRestartService,
  stackStopService,
  stackUp,
  takeoverTarget,
} from "./stacks/runtime.js";
import {
  loadStackContext,
  rejoinRunningStacks,
  stackStatuses,
} from "./stacks/status.js";
import {
  assertStackClaim,
  forgetStackOwners,
  recordStackOwner,
  releaseStackOwner,
  stackRefcounted,
} from "./stacks/owners.js";
import { resolveStackNamespace } from "./stacks/namespace.js";
import { downOldProject } from "./stacks/takeover.js";
import { assertNoQuestions } from "./stacks/questions-first.js";
import { assertSharedRoutesFree } from "./stacks/shared-routes.js";
import { getWorkspaceByName } from "./environment-manager/workspaces.js";
import type { StackConfig } from "./stacks/types.js";
import { product } from "../shared/product.js";
import { sharedEdgeSilent, stackServer } from "../edge/server-routes.js";
import { STACK_HEALTH_UNKNOWN_EXIT } from "../shared/constants.js";
import { cmdStackExec } from "./stack-exec-command.js";

function serviceFlag(args: string[]): {
  service?: string;
  useVolumesOf?: string;
  rest: string[];
} {
  const rest: string[] = [];
  let service: string | undefined;
  let useVolumesOf: string | undefined;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--service") service = args[++i];
    else if (args[i] === "--use-volumes-of") {
      useVolumesOf = args[++i];
      if (!useVolumesOf)
        throw new Error("--use-volumes-of takes a project name");
    } else rest.push(args[i]);
  }
  return { service, useVolumesOf, rest };
}

export async function resolveStacksSecretEnv(
  targets: StackConfig[],
  provider: () => SecretsProvider = getSecretsProvider,
): Promise<Map<string, Record<string, string>>> {
  const out = new Map<string, Record<string, string>>();
  const needing = targets.filter((s) => Object.keys(s.secretEnv ?? {}).length);
  if (!needing.length) return out;
  const p = provider();
  const failures: string[] = [];
  for (const s of needing) {
    const r = await resolveStackSecretEnv(s, p);
    if (r.ok) out.set(s.name, r.env);
    else failures.push(r.message);
  }
  if (failures.length) throw new Error(failures.join("\n"));
  return out;
}

function stackHealthCommand(args: string[], service?: string): void {
  let failed = false;
  let unknown = false;
  try {
    const ctx = loadStackContext();
    const names = args.filter((a) => !a.startsWith("-"));
    if (!names.length)
      throw new Error(
        `Usage: stack health <name…>  (known: ${Object.keys(ctx.stacks).join(", ")})`,
      );
    for (const n of names) {
      const s = ctx.stacks[n];
      const h = s
        ? stackHealth(ctx, s, service)
        : { ok: false, detail: `unknown stack "${n}"` };
      if (h.ok === false) failed = true;
      if (h.ok === null) unknown = true;
      const mark =
        h.ok === true
          ? chalk.green("✓")
          : h.ok === false
            ? chalk.red("✗")
            : chalk.gray("?");
      console.log(`${mark} ${n}  ${h.detail}`);
    }
  } catch (e) {
    console.error(chalk.gray(`? ${(e as Error).message}`));
    unknown = true;
  }
  process.exitCode = failed ? 1 : unknown ? STACK_HEALTH_UNKNOWN_EXIT : 0;
}

export async function ensureEdge(ctx: StackContext): Promise<void> {
  if (!ctx.server && sharedEdgeSilent())
    throw new Error(
      `the shared edge holds a lease for this Den but is not answering, so no stack is started (this Den's own edge would not serve it). Start the shared edge, or set edge.server: off in config/local/user.yml and run ${product().cli} web restart`,
    );
  if (!ctx.server && ctx.edge.managed !== false) await edgeUp(ctx.edge);
}

async function removeRoutes(ctx: StackContext, s: StackConfig): Promise<void> {
  if (!ctx.server) return;
  for (const problem of await ctx.server.remove(
    projectName(s.name, ctx.workspace),
  ))
    console.log(
      chalk.yellow(`  ! the edge has not applied the removal yet (${problem})`),
    );
}

async function rejoin(ctx: StackContext): Promise<void> {
  rejoinRunningStacks(console.log, ctx.server);
  await flushRoutes(ctx);
}

async function flushRoutes(ctx: StackContext): Promise<void> {
  for (const problem of (await ctx.server?.flush()) ?? [])
    console.log(
      chalk.yellow(
        `  ! the edge saved the routes but has not applied them (${problem})`,
      ),
    );
}

async function stackServiceCommand(
  ctx: StackContext,
  verb: "up" | "down" | "restart",
  names: string[],
  service: string,
  known?: Map<string, Record<string, string>>,
): Promise<void> {
  const { stacks } = ctx;
  if (verb === "down") {
    for (const n of names) {
      console.log(chalk.cyan(`▼ ${n} ${service}`));
      stackStopService(ctx, stacks[n], service);
    }
    return;
  }
  const secrets =
    known ?? (await resolveStacksSecretEnv(names.map((n) => stacks[n])));
  await assertSharedRoutesFree(ctx, names);
  if (verb === "up") await ensureEdge(ctx);
  for (const n of names) {
    const opts = { secretEnv: secrets.get(n) };
    if (verb === "restart") {
      console.log(chalk.cyan(`↻ ${n} ${service}`));
      stackRestartService(ctx, stacks[n], service, opts);
      continue;
    }
    console.log(chalk.cyan(`▶ ${n} ${service}`));
    const claimed = stackRefcounted(ctx)
      ? assertStackClaim(ctx, stacks[n], ctx.denWorkspace)
      : [];
    stackUp(ctx, stacks[n], { ...opts, service });
    await flushRoutes(ctx);
    if (stackRefcounted(ctx) && !claimed.length)
      recordStackOwner(ctx, stacks[n], ctx.denWorkspace);
  }
  if (verb === "up") await rejoin(ctx);
}

function releaseClaims(stateDir: string, names: string[]): void {
  for (const n of names)
    console.log(
      releaseStackByName(stateDir, n)
        ? chalk.green(`✓ ${n}: claim released`)
        : chalk.gray(`${n}: no claim`),
    );
}

async function downOldProjectStacks(
  ctx: StackContext,
  names: string[],
): Promise<boolean> {
  const slug = ctx.denWorkspace;
  if (!slug || getWorkspaceByName(slug)) return false;
  if (!ctx.server) assertNotAdopted(ctx.edge.stateDir);
  for (const n of names) {
    console.log(chalk.cyan(`▼ ${n} of project ${slug}`));
    const s = ctx.stacks[n] ?? { name: n, routes: {} };
    downOldProject(takeoverTarget(ctx, s as StackConfig), slug);
    await removeRoutes({ ...ctx, workspace: slug }, s as StackConfig);
  }
  return true;
}

function printStacks(ctx: StackContext): void {
  for (const s of stackStatuses(ctx)) {
    console.log(
      chalk.bold(`${s.name}`) +
        chalk.gray(
          `  ${s.repo}${s.dir ? `/${s.dir}` : ""}  project ${s.project}`,
        ),
    );
    for (const route of s.routes)
      console.log(`  ${route.url}  → ${route.target}`);
    if (s.uses.length) console.log(chalk.gray(`  uses ${s.uses.join(", ")}`));
  }
}

export async function cmdStack(argv: string[]): Promise<void> {
  if (argv[0] === "exec") return cmdStackExec(argv.slice(1));
  return stackMain(argv);
}

async function stackMain(argv: string[]): Promise<void> {
  const { service, useVolumesOf, rest } = serviceFlag(argv);
  const [sub = "ls", ...args] = rest;
  if (sub === "health") return stackHealthCommand(args, service);
  const ctx = loadStackContext();
  ctx.server = (await stackServer()) ?? undefined;
  const { edge, stacks } = ctx;
  const names = args.filter((a) => !a.startsWith("-"));
  if (ctx.denWorkspace && ctx.namespaceSource === "workspace")
    for (const w of resolveStackNamespace(ctx.denWorkspace).warnings)
      console.error(chalk.yellow(`⚠ ${w}`));
  const claims = (targets: string[]): Map<string, string[]> => {
    const out = new Map<string, string[]>();
    if (!stackRefcounted(ctx)) return out;
    for (const n of targets)
      if (stacks[n])
        out.set(n, assertStackClaim(ctx, stacks[n], ctx.denWorkspace));
    return out;
  };
  const pick = () => {
    if (!names.length)
      throw new Error(
        `Usage: stack ${sub} <name…>  (known: ${Object.keys(stacks).join(", ")})`,
      );
    return names;
  };
  if (useVolumesOf && (sub !== "up" || service))
    throw new Error("--use-volumes-of goes with a whole stack up");
  if (sub === "down" && (await downOldProjectStacks(ctx, pick()))) return;
  switch (sub) {
    case "ls":
      printStacks(ctx);
      return;
    case "up": {
      if (service) return stackServiceCommand(ctx, "up", pick(), service);
      const order = startOrder(pick(), stacks);
      await assertSharedRoutesFree(ctx, order);
      const secrets = await resolveStacksSecretEnv(order.map((n) => stacks[n]));
      const shared = claims(order);
      await ensureEdge(ctx);
      await rejoin(ctx);
      assertNoQuestions(ctx, order, secrets, names, useVolumesOf);
      for (const n of order) {
        console.log(chalk.cyan(`\n▶ ${n} (${projectName(n, ctx.workspace)})`));
        if (shared.get(n)?.length)
          console.log(
            chalk.gray(
              `  shared with [${shared.get(n)!.join(", ")}] (stack namespace ${ctx.workspace})`,
            ),
          );
        stackUp(ctx, stacks[n], {
          build: args.includes("--build"),
          secretEnv: secrets.get(n),
          useVolumesOf: names.includes(n) ? useVolumesOf : undefined,
        });
        await flushRoutes(ctx);
        if (stackRefcounted(ctx))
          recordStackOwner(ctx, stacks[n], ctx.denWorkspace);
        for (const route of Object.keys(stacks[n].routes))
          console.log(chalk.green(`  ✓ ${routeUrl(`${route}.${n}`, edge)}`));
      }
      await rejoin(ctx);
      return;
    }
    case "restart": {
      const secrets = await resolveStacksSecretEnv(
        pick().map((n) => stacks[n]),
      );
      if (service)
        return stackServiceCommand(ctx, "restart", pick(), service, secrets);
      await assertSharedRoutesFree(ctx, pick());
      const shared = claims(pick());
      await ensureEdge(ctx);
      await rejoin(ctx);
      assertNoQuestions(ctx, pick(), secrets);
      for (const n of pick()) {
        console.log(chalk.cyan(`↻ ${n}`));
        if (shared.get(n)?.length)
          console.log(
            chalk.yellow(
              `  Warning: restarting a shared stack — this interrupts [${shared.get(n)!.join(", ")}]`,
            ),
          );
        stackRestart(ctx, stacks[n], {
          build: args.includes("--build"),
          secretEnv: secrets.get(n),
        });
        await flushRoutes(ctx);
        if (stackRefcounted(ctx))
          recordStackOwner(ctx, stacks[n], ctx.denWorkspace);
      }
      await rejoin(ctx);
      return;
    }
    case "down":
      if (service) return stackServiceCommand(ctx, "down", pick(), service);
      for (const n of startOrder(pick(), stacks)
        .reverse()
        .filter((n) => names.includes(n))) {
        if (stackRefcounted(ctx) && !args.includes("--force")) {
          const r = releaseStackOwner(ctx, stacks[n], ctx.denWorkspace);
          if (!r.stop) {
            console.log(
              chalk.cyan(
                `▼ ${n}: detached project "${ctx.denWorkspace}" — ${projectName(n, ctx.workspace)} still running for [${r.remaining.join(", ")}]`,
              ),
            );
            continue;
          }
        }
        console.log(chalk.cyan(`▼ ${n}`));
        stackDown(ctx, stacks[n]);
        forgetStackOwners(ctx, stacks[n]);
        await removeRoutes(ctx, stacks[n]);
      }
      await rejoin(ctx);
      return;
    case "ps":
      for (const n of pick())
        console.log(chalk.bold(n) + "\n" + stackPs(ctx, stacks[n]));
      return;
    case "logs":
      process.exitCode = stackLogs(
        ctx,
        stacks[pick()[0]],
        args.filter((a) => a !== names[0]),
      );
      return;
    case "release":
      return releaseClaims(edge.stateDir, pick());
    default:
      throw new Error(
        `Unknown stack command "${sub}". Use: ls | up | down | restart | health | ps | logs | release | exec`,
      );
  }
}
