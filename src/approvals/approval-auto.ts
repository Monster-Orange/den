import type { PolicyKind } from "./approval-policy.js";

export function autoDecision(
  deps: {
    autoAllow?: (
      action: string,
      agent: string,
      workspace: string | undefined,
    ) => string | null;
  },
  o: {
    ran: { kind: PolicyKind; from: string } | null;
    heldBy: string | undefined;
    askAnyway: boolean;
    action: string;
    checked: { personOnly?: boolean; areas?: unknown[]; selfEnd?: boolean };
    agent: string | undefined;
    workspace: string | undefined;
  },
): string | null {
  if (
    o.action === "agent_stop" &&
    o.agent &&
    o.checked.selfEnd === true &&
    !o.askAnyway
  )
    return "an agent ending itself";
  if (o.ran) return `approvals policy: ${o.ran.kind} (${o.ran.from})`;
  try {
    return o.agent &&
      !o.checked.personOnly &&
      !o.checked.areas?.length &&
      !o.heldBy &&
      !o.askAnyway
      ? (deps.autoAllow?.(o.action, o.agent, o.workspace) ?? null)
      : null;
  } catch {
    return null;
  }
}
