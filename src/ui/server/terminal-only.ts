import { product } from "../../shared/product.js";

export function terminalOnly(
  agent: unknown,
  cmd: string,
  target: string,
  dir?: string,
): string {
  const why = `"${cmd}" requires an interactive terminal (HITL).`;
  if (agent) return why;
  const line = dir
    ? `cd ${dir}\n  ${target}`
    : `${product().cli} ${cmd} ${target}`;
  return `${why}\nRun in your terminal:\n  ${line}`;
}
