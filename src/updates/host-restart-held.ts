import { line, reviewLines } from "../shared/review-lines.js";
import type { RefreshResult } from "../shared/sessions/host-refresh.js";
import { HOST_RESTART_TITLE } from "../shared/sessions/host-refresh-state.js";
import { isPersonal } from "../shared/agents/sandbox-rollout.js";
import type { HeldOpCheck } from "../ui/cli/agent-ops.js";
import type { HeldOp } from "../ui/server/held-actions.js";

export interface HostRestartOpDeps {
  refreshing: () => boolean;
  waitSeconds: () => number;
  start: (o?: { idleOnly: true }) => Promise<RefreshResult | null>;
  log?: (line: string) => void;
  personal?: () => boolean;
  turnsRunning?: () => Promise<boolean>;
  hold?: (card: HeldOpCheck<object>, agent?: string) => void;
}

async function hostRestartPersonOnly(d: HostRestartOpDeps): Promise<boolean> {
  if (!isPersonal(d.personal) || !d.turnsRunning) return true;
  try {
    return await d.turnsRunning();
  } catch {
    return true;
  }
}

export function hostRestartOp(d: HostRestartOpDeps): HeldOp {
  const op: HeldOp = {
    async check() {
      if (d.refreshing())
        return {
          ok: false,
          error:
            "Den is already restarting the terminal host when agents are idle: doctor's terminal host row says since when",
        };
      const min = String(Math.max(1, Math.ceil(d.waitSeconds() / 60)));
      return {
        ok: true,
        ...((await hostRestartPersonOnly(d))
          ? { personOnly: true as const }
          : {}),
        args: {},
        summary: HOST_RESTART_TITLE.replace(/^R/, "r"),
        params: { min },
        ...reviewLines([
          line(
            `Waits until no agent is mid-turn (at most ${min} min), then restarts the terminal host on the installed Den.`,
            "ap.det.host_restart.wait",
            { min },
          ),
          line(
            "The agents it ran resume where they were; open terminals end. The activity trail says how it went.",
            "ap.det.host_restart.resume",
          ),
        ]),
      };
    },
    async run(_a, asked) {
      if (d.refreshing())
        return {
          ok: true,
          already: true,
          note: "Den is already restarting the terminal host when agents are idle",
        };
      const routine = !!asked?.decidedBy?.startsWith("auto:");
      const holdIt = async (): Promise<boolean> => {
        const c = await op.check({});
        if (!c.ok || !d.hold) return false;
        d.hold({ ...c, personOnly: true }, asked?.agent);
        return true;
      };
      if (routine && (await hostRestartPersonOnly(d))) {
        const held = await holdIt();
        return {
          ok: true,
          held,
          note: "An agent turn started since the ask: Den didn't restart the terminal host. It waits for the person's Allow in the bell.",
        };
      }
      (routine ? d.start({ idleOnly: true }) : d.start())
        .then(async (r) => {
          if (r?.did === "held") await holdIt();
        })
        .catch((e: unknown) =>
          d.log?.(`  ⚠ terminal host restart: ${(e as Error).message}`),
        );
      return {
        ok: true,
        started: true,
        note: routine
          ? "Den restarts the terminal host now if no agent is mid-turn; a turn running then holds it for the person's Allow"
          : "Den restarts the terminal host once no agent is mid-turn; the activity trail (terminal-host) and doctor say how it went",
      };
    },
  };
  return op;
}
