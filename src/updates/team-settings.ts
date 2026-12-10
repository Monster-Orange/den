import { product } from "../shared/product.js";
import { ENGINE_PACKAGE, getDistRoot } from "../shared/paths.js";
import { runCommand } from "./den-update.js";
import {
  hasOrigin,
  mover,
  pullRemotePin,
  quietGit,
  readRemotePin,
  type RawRun,
  type Run,
} from "./distribution-pin.js";

export interface SettingsChange {
  id: string;
  by: string | null;
  ref: string;
}

export async function settingsChange(
  root: string,
  name: string,
  file: string,
  raw: RawRun,
): Promise<SettingsChange | null> {
  const run: Run = quietGit(raw);
  if (!(await hasOrigin(root, run))) return null;
  const remote = await readRemotePin(root, name, run);
  if (!remote) return null;
  const log = await run(
    [
      "git",
      "log",
      "-1",
      "--format=%H%n%an%n%ae",
      `HEAD..${remote.ref}`,
      "--",
      file,
    ],
    root,
  );
  const [id, ...who] = log.out.split("\n");
  if (log.code !== 0 || !id.trim()) return null;
  return { id: id.trim(), by: mover(who.join("\n")), ref: remote.ref };
}

export async function pullSettings(
  root: string,
  name: string,
  raw: RawRun,
): Promise<string | null> {
  const run = quietGit(raw);
  const remote = await readRemotePin(root, name, run);
  if (!remote)
    return "Den couldn't read the distribution's repo, so it left it alone";
  const pulled = await pullRemotePin(root, remote.ref, run);
  return pulled.ok ? null : pulled.why;
}

interface Approvals {
  enabled: () => boolean;
  actions: import("../approvals/approval-routes.js").HeldActions;
  queue: import("../approvals/approvals.js").ApprovalQueue;
}

export function settingsDeps(
  root: () => string,
  raw: RawRun,
  approvals: () => Approvals,
  ttlMs: () => number,
) {
  const held = async (reason: string) => {
    const ap = approvals();
    if (!ap.enabled()) return null;
    const ok = await ap.actions.den_restart_server.check({
      reason,
      pull: true,
    });
    return ok.ok ? { ap, ok } : null;
  };
  return {
    settingsChange: () =>
      settingsChange(root(), ENGINE_PACKAGE, product().configFile, raw),
    askRestart: async (reason: string) => {
      const h = await held(reason);
      h?.ap.queue.request({
        actor: "den:update-check",
        action: "den_restart_server",
        args: h.ok.args,
        summary: h.ok.summary,
        params: h.ok.params,
        details: h.ok.details,
        ttlMs: ttlMs(),
      });
    },
    restartForSettings: async (reason: string) => {
      const h = await held(reason);
      if (!h) return { ok: false, error: "this Den can't restart itself" };
      return (await h.ap.actions.den_restart_server.run(h.ok.args, {
        id: "",
        decidedBy: "auto:server_agent.team_version: auto",
      })) as { ok: boolean; error?: string };
    },
  };
}

export function pullOnRestart(): Promise<string | null> {
  return pullSettings(getDistRoot(), ENGINE_PACKAGE, runCommand);
}
