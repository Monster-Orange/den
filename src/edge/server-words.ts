import { product } from "../shared/product.js";
import type { EdgeError } from "./server-client.js";
import type { TakenPort } from "./server-register.js";

export function sayTaken(taken: TakenPort, log: (line: string) => void): void {
  if (taken.previous !== undefined)
    log(
      `\n  ! the web port moved from ${taken.previous} to ${taken.port}. ` +
        `Restart agents that are already running: they still call port ${taken.previous}.`,
    );
  if (taken.problem)
    log(
      `  ! the edge saved this Den's address but has not applied it yet (${taken.problem})`,
    );
  if (taken.ignored !== undefined)
    log(
      `  ! web.port ${taken.ignored} is not used: the edge's lease keeps port ${taken.port}. ` +
        `Set edge.server: off to use web.port.`,
    );
  for (const host of taken.conflicts)
    log(`  ! the edge keeps its own certificate for ${host}`);
}

export function sayRefused(e: EdgeError, log: (line: string) => void): void {
  log(`\n  ! the edge refused this Den: ${e.message}`);
  if (e.code === "token_mismatch")
    log(
      `    Run \`den-edge release ${e.owner ?? "<id>"}\`, then start ${product().title} again.`,
    );
}
