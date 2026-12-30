import { execFile } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { cliEntrypoint } from "../../shared/engine.js";
import { getWorkspaceByName } from "../environment-manager/workspaces.js";
import { readStacks } from "./config.js";
import { startOrder } from "./render.js";
import type { StackContext } from "./runtime.js";
import { stackMarkedDown } from "./stack-down-mark.js";
import { loadStackContext } from "./status.js";

export { markStackDown, markStackUp } from "./stack-down-mark.js";

const DOWN_TIMEOUT_MS = 120_000;
const DOCKER_TIMEOUT_MS = 5_000;

export interface StopRunner {
  down(args: string[]): Promise<boolean>;
  dockerAnswers(): Promise<boolean>;
}

export type StopResult =
  | { unreadable: string }
  | { left: [] }
  | { left: string[]; dockerAnswered: boolean };

const succeeds = (command: string, args: string[], timeout: number) =>
  new Promise<boolean>((resolve) => {
    execFile(command, args, { timeout }, (err) => resolve(!err));
  });

const realRunner: StopRunner = {
  down: (args) => {
    const cli = cliEntrypoint();
    return succeeds(cli.command, [...cli.args, ...args], DOWN_TIMEOUT_MS);
  },
  dockerAnswers: () =>
    succeeds(
      "docker",
      ["version", "--format", "{{.Server.Version}}"],
      DOCKER_TIMEOUT_MS,
    ),
};

interface Read {
  ctx: StackContext | null;
  unreadable?: string;
}

function declaredStacks(slug: string): number {
  const workspace = getWorkspaceByName(slug) ? slug : undefined;
  return Object.keys(readStacks(undefined, { workspace })).length;
}

function readProject(slug: string): Read {
  try {
    if (!declaredStacks(slug)) return { ctx: null };
    const ctx = loadStackContext(slug);
    return ctx.namespaceSource === "env"
      ? { ctx: null, unreadable: "DEN_STACK_WORKSPACE is set; unset it" }
      : { ctx };
  } catch (e) {
    return { ctx: null, unreadable: (e as Error).message };
  }
}

export function deleteAnswerMs(slug: string): number {
  return 60_000 + projectStackCount(slug) * DOWN_TIMEOUT_MS;
}

export function projectStackCount(slug: string): number {
  try {
    return declaredStacks(slug);
  } catch {
    return 0;
  }
}

function mayBeRunning(ctx: StackContext): string[] {
  const names = Object.keys(ctx.stacks);
  return startOrder(names, ctx.stacks)
    .reverse()
    .filter((name) => {
      const dir = path.join(
        ctx.edge.stateDir,
        "stacks",
        `${name}-${ctx.workspace}`,
      );
      return fs.existsSync(dir) && !stackMarkedDown(dir);
    });
}

export async function stopProjectStacks(
  slug: string,
  run: StopRunner = realRunner,
): Promise<StopResult> {
  const { ctx, unreadable } = readProject(slug);
  if (unreadable) return { unreadable };
  if (!ctx) return { left: [] };
  const left: string[] = [];
  for (const name of mayBeRunning(ctx))
    if (!(await run.down(["stack", "down", name, "-w", slug]))) left.push(name);
  if (!left.length) return { left: [] };
  return { left, dockerAnswered: await run.dockerAnswers() };
}

export async function stacksRefusal(slug: string, run?: StopRunner) {
  const stopped = await stopProjectStacks(slug, run);
  if ("unreadable" in stopped)
    return {
      status: 409,
      body: {
        ok: false,
        code: "stacks_unreadable",
        error: `not deleted: can't read its stacks: ${stopped.unreadable}`,
      },
    };
  if (!("dockerAnswered" in stopped)) return null;
  return {
    status: 409,
    body: {
      ok: false,
      code: "stacks_running",
      error: `not deleted: could not stop ${stopped.left.join(", ")}`,
      stacks: stopped.left,
      dockerAnswered: stopped.dockerAnswered,
    },
  };
}
