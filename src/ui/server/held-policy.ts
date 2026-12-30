import {
  approvalsView,
  lockedWrites,
  policyFor,
  readPolicySetting,
  writeTargets,
  writesNow,
  type PolicyKind,
  type PolicySetting,
} from "../../approvals/approval-policy.js";
import { markSelfUpdate, noteDontAsk } from "../../approvals/card-extras.js";
import { dontAskDeps, type PolicyAsk } from "../../approvals/dont-ask.js";
import { noteStopWatch, stopWatchDeps } from "../../approvals/stop-watch.js";
import type { Approval } from "../../approvals/approvals.js";
import type { NotificationStore } from "../../notifications/notifications.js";
import { readUserConfig, type InstallMode } from "../../shared/den-config.js";
import { readWorkspacesFile } from "../../projects/environment-manager/workspaces.js";

export function heldPolicyDeps(o: {
  installMode: (user: ReturnType<typeof readUserConfig>) => InstallMode;
  selfUpdateAsks: (action: string) => boolean;
  projectPolicy: (project: string) => PolicySetting | undefined;
  write: (project: string | undefined, next: Record<string, unknown>) => void;
  projectOf: (a: Approval) => string | undefined;
  store: () => Pick<NotificationStore, "add">;
}) {
  const policy = (
    action: string,
    project: string | undefined,
    widens: boolean,
    ask: PolicyAsk | undefined,
    install?: PolicySetting,
    own?: PolicySetting,
  ): { kind: PolicyKind; from: string } => {
    const user = readUserConfig();
    if (o.selfUpdateAsks(action))
      return { kind: "ask", from: "server_agent.self_update: ask" };
    return policyFor(action, {
      widens,
      mode: o.installMode(user),
      ...(ask?.category ? { setting: { category: ask.category } } : {}),
      areas: ask?.areas,
      install: install ?? readPolicySetting(user.approvals),
      project: own ?? (project ? o.projectPolicy(project) : undefined),
      targets: writeTargets(action, ask?.args ?? {}, project),
    });
  };
  const saved = {
    policy,
    read: (project?: string) =>
      project
        ? readWorkspacesFile().workspaces?.[project]?.approvals
        : readUserConfig().approvals,
    write: (next: PolicySetting, project?: string) =>
      o.write(project, { ...next }),
  };
  const stopWatch = stopWatchDeps({
    ...saved,
    note: (a, said) =>
      noteStopWatch(o.store(), a, o.projectOf(a as Approval), said),
  });
  const dontAsk = dontAskDeps({
    ...saved,
    note: (a, error) =>
      noteDontAsk(o.store(), a, o.projectOf(a as Approval), error),
  });
  const settings = (raw: unknown, mode: InstallMode = "strict") => {
    const v = approvalsView(raw, mode);
    const user = readUserConfig();
    return {
      approvals_policy: v.policy,
      approvals_watch: v.watch,
      approvals_critical: v.critical,
      approvals_settings: v.settings,
      approvals_writes: v.writes,
      approvals_writes_locked: lockedWrites(mode),
      approvals_writes_same: writesNow(o.installMode(user), {
        ...readPolicySetting(user.approvals),
        writes: undefined,
      }),
      approvals_writes_now: markSelfUpdate(
        writesNow(o.installMode(user), readPolicySetting(user.approvals)),
        o.selfUpdateAsks,
      ),
    };
  };
  return { policy, savers: { dontAsk, stopWatch }, settings };
}
