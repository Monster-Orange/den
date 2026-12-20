import { deletedHolder } from "./deleted-holder.js";
import {
  composeEnv,
  resolve,
  secretComposeEnv,
  takeoverTarget,
  type StackContext,
} from "./runtime.js";
import { planTakeover } from "./takeover.js";

export function assertNoQuestions(
  ctx: StackContext,
  order: string[],
  secrets: Map<string, Record<string, string>>,
  choiceFor: (name: string) => string | undefined = () => undefined,
): void {
  if (order.length < 2) return;
  for (const n of order) {
    const s = ctx.stacks[n];
    const env = {
      ...composeEnv(ctx, s),
      ...secretComposeEnv(s, secrets.get(n)),
    };
    const target = takeoverTarget(ctx, s, choiceFor(n));
    planTakeover(target, resolve(ctx, s, env), deletedHolder(target));
  }
}
