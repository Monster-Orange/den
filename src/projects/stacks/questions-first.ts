import * as fs from "fs";
import * as path from "path";
import { getStateDir } from "../../shared/paths.js";
import { deletedHolder } from "./deleted-holder.js";
import {
  composeEnv,
  resolve,
  secretComposeEnv,
  takeoverTarget,
  type StackContext,
} from "./runtime.js";
import { listedProjects } from "./old-projects.js";
import { planTakeover, type TakeoverTarget } from "./takeover.js";

const names = (dir: string, strip: string): string[] => {
  try {
    return fs.readdirSync(dir).map((d) => d.replace(strip, ""));
  } catch {
    return [];
  }
};

function maybeAsks(t: TakeoverTarget): boolean {
  const listed = listedProjects();
  if (!listed) return true;
  const prefix = `${t.stack}-`;
  const left = [
    ...names(path.join(t.edge.stateDir, "stacks"), "").flatMap((d) =>
      d.startsWith(prefix) ? [d.slice(prefix.length)] : [],
    ),
    ...names(
      path.join(getStateDir(), "stack-volumes", "released", t.stack),
      ".json",
    ),
  ];
  return left.some((ns) => ns !== t.workspace && !listed.namespaces.has(ns));
}

export function assertNoQuestions(
  ctx: StackContext,
  order: string[],
  secrets: Map<string, Record<string, string>>,
  named: string[] = [],
  choice?: string,
): void {
  if (order.length < 2) return;
  for (const n of order) {
    const s = ctx.stacks[n];
    const env = {
      ...composeEnv(ctx, s),
      ...secretComposeEnv(s, secrets.get(n)),
    };
    const target = takeoverTarget(
      ctx,
      s,
      named.includes(n) ? choice : undefined,
    );
    if (!maybeAsks(target)) continue;
    planTakeover(target, resolve(ctx, s, env), deletedHolder(target));
  }
}
