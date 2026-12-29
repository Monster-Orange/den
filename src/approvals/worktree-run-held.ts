import { createHash } from "node:crypto";
import type { HeldAction, HeldAsker, HeldCheck } from "./approval-routes.js";
import type { AskedBy } from "./approvals.js";
import { line, reviewLines } from "./review-lines.js";
import type { RunAsk } from "../projects/worktree-run/runs.js";

export type WorktreeTarget =
  | {
      ok: true;
      address: string;
      workspace: string;
      dir: string;
      branch: string;
      command: string;
      secrets: string;
      url: string | null;
      mainRunning: boolean;
    }
  | { ok: false; error: string };

export interface WorktreeRunDeps {
  target: (
    service: string,
    workspace: string | undefined,
    worktree: string,
    agent: string,
  ) => Promise<WorktreeTarget>;
  start: (ask: RunAsk) => Promise<unknown>;
}

type Target = Extract<WorktreeTarget, { ok: true }>;

const text = (v: unknown): string => (typeof v === "string" ? v : "");

const fingerprint = (t: Target): string =>
  createHash("sha256")
    .update(JSON.stringify([t.address, t.command, t.dir, t.branch, t.secrets]))
    .digest("hex")
    .slice(0, 32);

function placeLine(t: Target) {
  if (t.mainRunning)
    return t.url
      ? line(
          `It takes the main checkout's place at ${t.url} until it ends.`,
          "ap.det.service_try.takes",
          { url: t.url },
        )
      : line(
          "It takes the main checkout's place until it ends. It has no address to open.",
          "ap.det.service_try.takes_no_url",
        );
  return t.url
    ? line(
        `The main checkout isn't running it now. It will be at ${t.url}.`,
        "ap.det.service_try.idle",
        { url: t.url },
      )
    : line(
        "The main checkout isn't running it now. It has no address to open.",
        "ap.det.service_try.idle_no_url",
      );
}

function card(t: Target): HeldCheck {
  return {
    ok: true,
    personOnly: true,
    args: {
      service: t.address,
      workspace: t.workspace,
      worktree: t.dir,
      up: fingerprint(t),
    },
    summary: `run ${t.address} from its own worktree ${t.dir} (branch ${t.branch}): ${t.command}`,
    params: {
      doKey: "service_try.worktree",
      service: t.address,
      workspace: t.workspace,
      folder: t.dir,
      branch: t.branch,
      command: t.command,
    },
    ...reviewLines([
      line(`Folder: ${t.dir}`, "ap.det.service_try.folder", { folder: t.dir }),
      line(`Branch: ${t.branch}`, "ap.det.service_try.branch", {
        branch: t.branch,
      }),
      line(`Command: ${t.command}`, "ap.det.service_try.command", {
        command: t.command,
      }),
      line(
        "It runs outside the sandbox, on this computer, as you. The agent can change the code while it runs.",
        "ap.det.service_try.outside",
      ),
      placeLine(t),
      t.mainRunning
        ? line(
            "It ends when the agent ends it, when the agent stops, or after 1 hour. Then the main checkout starts again.",
            "ap.det.service_try.ends_restart",
          )
        : line(
            "It ends when the agent ends it, when the agent stops, or after 1 hour.",
            "ap.det.service_try.ends",
          ),
      line("Den asks you every time.", "ap.det.service_try.every"),
    ]),
  };
}

export async function worktreeCard(
  d: WorktreeRunDeps | undefined,
  a: Record<string, unknown>,
  who?: HeldAsker,
  o?: { again?: boolean },
): Promise<{ card: HeldCheck; target?: Target }> {
  const no = (error: string) => ({ card: { ok: false as const, error } });
  if (!d) return no("this Den can't run a service from a worktree");
  if (!who?.agent) return no("only an agent can ask to run its own worktree");
  const service = text(a.service);
  const worktree = text(a.worktree);
  if (!service || !worktree)
    return no("give service and worktree (a folder or a branch)");
  const named = text(a.workspace);
  if (!o?.again && named && named !== who.project)
    return no("an agent runs only its own project's services");
  const t = await d.target(
    service,
    text(a.workspace) || who.project,
    worktree,
    who.agent ?? "",
  );
  if (!t.ok) return no(t.error);
  if ((o?.again || a.up !== undefined) && a.up !== fingerprint(t))
    return no(
      `the folder, branch, command or secrets of ${t.address} changed after this was asked, so the Allow is not for it: ask again`,
    );
  return { card: card(t), target: t };
}

export async function startWorktreeRun(
  d: WorktreeRunDeps | undefined,
  a: Record<string, unknown>,
  asked?: AskedBy,
): Promise<unknown> {
  const { card: c, target: t } = await worktreeCard(
    d,
    a,
    { agent: asked?.agent },
    { again: true },
  );
  if (!c.ok || !t) return { ok: false, error: c.ok ? "" : c.error };
  return d!.start({
    address: t.address,
    workspace: t.workspace,
    agent: asked!.agent!,
    dir: t.dir,
    branch: t.branch,
    command: t.command,
  });
}

export function withWorktreeRun(
  plain: HeldAction,
  run: WorktreeRunDeps | undefined,
): HeldAction {
  return {
    ...plain,
    check: (a, who, o) =>
      a.worktree === undefined
        ? plain.check(a, who, o)
        : worktreeCard(run, a, who ?? o?.asked, o).then((r) => r.card),
    run: (a, asked) =>
      a.worktree === undefined
        ? plain.run(a, asked)
        : startWorktreeRun(run, a, asked),
  };
}
