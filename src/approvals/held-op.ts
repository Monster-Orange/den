import type { HeldOpCheck } from "../agents/held-ops-cli.js";
import type { HeldAction, HeldAsker, HeldCheck } from "./approval-routes.js";
import type { AskedBy } from "./approvals.js";

export interface HeldOp {
  check: (
    args: Record<string, unknown>,
    who?: HeldAsker,
    o?: { again?: boolean },
  ) => HeldOpCheck<object> | Promise<HeldOpCheck<object>>;
  run: (args: Record<string, unknown>, asked?: AskedBy) => Promise<unknown>;
}

export const heldOpAction = (
  o: HeldOp | undefined,
  missing: string,
): HeldAction => ({
  check(a, who, opts): HeldCheck | Promise<HeldCheck> {
    if (!o) return { ok: false, error: missing };
    const copy = (c: HeldOpCheck<object>): HeldCheck =>
      c.ok ? { ...c, args: { ...c.args } } : c;
    const c = o.check(a, who, opts);
    return c instanceof Promise ? c.then(copy) : copy(c);
  },
  run: (a, asked) => o!.run(a, asked),
});

export interface HubAllowDeps {
  hubPersonaAllow?: HeldOp;
  hubSkillAllow?: HeldOp;
}
