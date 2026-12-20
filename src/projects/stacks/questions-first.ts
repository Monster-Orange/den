import { assertNoQuestion, type StackContext } from "./runtime.js";

export function assertNoQuestions(
  ctx: StackContext,
  order: string[],
  secrets: Map<string, Record<string, string>>,
  choiceFor: (name: string) => string | undefined = () => undefined,
): void {
  if (order.length < 2) return;
  for (const n of order)
    if (ctx.stacks[n])
      assertNoQuestion(ctx, ctx.stacks[n], {
        secretEnv: secrets.get(n),
        useVolumesOf: choiceFor(n),
      });
}
