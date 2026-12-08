import type { HeldOpCheck } from "../agents/held-ops-cli.js";
import type { HeldAction, HeldOp } from "./held-actions.js";
import type { HeldCheck } from "./approvals.js";

export const heldOpAction = (
  o: HeldOp | undefined,
  missing: string,
): HeldAction => ({
  check(a, who): HeldCheck | Promise<HeldCheck> {
    if (!o) return { ok: false, error: missing };
    const copy = (c: HeldOpCheck<object>): HeldCheck =>
      c.ok ? { ...c, args: { ...c.args } } : c;
    const c = o.check(a, who);
    return c instanceof Promise ? c.then(copy) : copy(c);
  },
  run: (a, asked) => o!.run(a, asked),
});
