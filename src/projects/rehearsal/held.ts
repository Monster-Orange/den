import { createHash } from "node:crypto";
import * as path from "node:path";
import type {
  HeldAction,
  HeldActions,
} from "../../approvals/approval-routes.js";
import {
  line,
  reviewLines,
  type ReviewLine,
} from "../../approvals/review-lines.js";
import { isServerScope } from "../../shared/agents/server-agent.js";
import { getStateDir } from "../../shared/paths.js";
import { dockerCli, type Docker } from "./docker.js";
import { planKeep, runKeep, KEEP } from "./keep.js";
import {
  planRehearsal,
  type PlannedFile,
  type Planned,
  type RehearsalPlan,
} from "./plan.js";
import { runRehearsal } from "./run.js";
import { findTarget, type FoundTarget } from "./target.js";

export interface RehearsalDeps {
  docker: Docker;
  stateDir: () => string;
  find: typeof findTarget;
  now: () => number;
}

const live: RehearsalDeps = {
  docker: dockerCli,
  stateDir: getStateDir,
  find: findTarget,
  now: Date.now,
};

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const list = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
const short = (id: string) => id.replace(/^sha256:/, "").slice(0, 12);
const size = (n: number) =>
  n < 1024
    ? `${n} B`
    : n < 1024 * 1024
      ? `${(n / 1024).toFixed(1)} KB`
      : `${(n / 1024 / 1024).toFixed(1)} MB`;
const digest = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);

const failed = (r: { code: string; detail: string }) => ({
  ok: false as const,
  error: `rehearsal.${r.code}: ${r.detail}`,
});

function located(
  d: RehearsalDeps,
  a: Record<string, unknown>,
  project: string | undefined,
): Planned<FoundTarget> & { project?: string } {
  const confined = Boolean(project && !isServerScope(project));
  const named = confined ? project : (str(a.project) ?? project);
  return {
    ...d.find(str(a.service) ?? "", str(a.database), named, confined),
    project: named,
  };
}

const serviceLine = (
  id: "db_rollback_rehearse" | "image_rollback_keep",
  v: { service: string; stack: string; project: string },
) =>
  line(
    `Service: ${v.service}, stack ${v.stack}, project ${v.project}`,
    `ap.det.${id}.service`,
    v,
  );

function rehearsalCard(plan: RehearsalPlan, workspace: string) {
  const { service, stack } = plan.target;
  const vars = { service, stack, project: workspace };
  const id = "db_rollback_rehearse";
  const file = (kind: "applies" | "undoes", f: PlannedFile): ReviewLine =>
    line(
      `${kind === "applies" ? "Applies" : "Undoes"}: ${f.path}, sha256 ${f.sha256.slice(0, 12)}`,
      `ap.det.${id}.${kind}`,
      { path: f.path, sha: f.sha256.slice(0, 12) },
    );
  const folder =
    "./" + path.relative(plan.target.repoPath, plan.target.build!.context);
  const folderShown = folder === "./" ? "." : folder;
  return {
    summary: `rehearse a database rollback of ${service} (${stack}, ${workspace}) on a throwaway copy`,
    params: vars,
    ...reviewLines([
      serviceLine(id, vars),
      line(
        `Database: a new ${plan.dbImageName} copy, filled from the dump`,
        `ap.det.${id}.database`,
        { image: plan.dbImageName },
      ),
      ...(plan.role
        ? [
            line(
              `The change and its undo run as database role ${plan.role}`,
              `ap.det.${id}.role`,
              { role: plan.role },
            ),
          ]
        : []),
      line(
        `Dump: ${plan.dump.path}, ${size(plan.dump.bytes)}, sha256 ${plan.dump.sha256.slice(0, 12)}`,
        `ap.det.${id}.dump`,
        {
          path: plan.dump.path,
          size: size(plan.dump.bytes),
          sha: plan.dump.sha256.slice(0, 12),
        },
      ),
      ...plan.apply.map((f) => file("applies", f)),
      ...plan.undo.map((f) => file("undoes", f)),
      line(
        `Builds: ${service} from ${folderShown} (the build may download; the running copy can't reach out)`,
        `ap.det.${id}.builds`,
        { service, folder: folderShown },
      ),
      line(
        `Then starts: ${service}'s current image, ${short(plan.appImage)}, with its settings, passwords included`,
        `ap.det.${id}.starts`,
        { service, image: short(plan.appImage) },
      ),
      line(
        "Health check: the service's own check. The command isn't shown because it can contain part of a password.",
        `ap.det.${id}.health`,
      ),
      line(
        "Kept apart while it runs: own private network with no way out, no published port, none of the stack's volumes",
        `ap.det.${id}.apart`,
      ),
      line(
        `Afterwards: removes only what this rehearsal made. Time limit ${plan.minutes} minutes.`,
        `ap.det.${id}.after`,
        { minutes: String(plan.minutes) },
      ),
    ]),
  };
}

function rehearsalAction(d: RehearsalDeps): HeldAction {
  let busy = false;
  const look = async (a: Record<string, unknown>, project?: string) => {
    const found = located(d, a, project);
    if (!found.ok) return found;
    const { target, workspace } = found.plan;
    const planned = await planRehearsal(
      target,
      {
        dump: str(a.dump) ?? "",
        apply: list(a.apply),
        undo: list(a.undo),
        timeoutMinutes: Number(a.timeout_minutes) || undefined,
        role: str(a.role),
      },
      d.docker,
    );
    if (!planned.ok) return planned;
    return {
      ok: true as const,
      plan: planned.plan,
      workspace,
      project: found.project,
    };
  };
  return {
    async check(a, who) {
      const seen = await look(a, who?.project ?? str(a.project));
      if (!seen.ok) return failed(seen);
      const { plan, workspace } = seen;
      const fingerprint = digest(plan);
      if (a.fingerprint && a.fingerprint !== fingerprint)
        return failed({
          code: "changed",
          detail: "the files or the images changed since the card; ask again",
        });
      const { service, stack, database } = plan.target;
      return {
        ok: true,
        args: {
          service: `${stack}/${service}`,
          database,
          dump: plan.dump.path,
          apply: plan.apply.map((f) => f.path),
          undo: plan.undo.map((f) => f.path),
          timeout_minutes: plan.minutes,
          ...(plan.role ? { role: plan.role } : {}),
          ...(seen.project ? { project: seen.project } : {}),
          fingerprint,
        },
        ...rehearsalCard(plan, workspace),
      };
    },
    async run(a) {
      if (busy)
        return failed({
          code: "busy",
          detail: "another rehearsal is running; ask again when it ends",
        });
      busy = true;
      try {
        const seen = await look(a, str(a.project));
        if (!seen.ok) return failed(seen);
        if (digest(seen.plan) !== a.fingerprint)
          return failed({ code: "changed", detail: "ask again" });
        return await runRehearsal(seen.plan, {
          docker: d.docker,
          stateDir: d.stateDir(),
        });
      } finally {
        busy = false;
      }
    },
  };
}

function keepAction(d: RehearsalDeps): HeldAction {
  const look = async (
    a: Record<string, unknown>,
    project: string | undefined,
    at: number,
  ) => {
    const found = located(
      d,
      { ...a, database: str(a.database) ?? str(a.service)?.split("/")[1] },
      project,
    );
    if (!found.ok) return found;
    const planned = await planKeep(
      found.plan.target,
      { docker: d.docker, stateDir: d.stateDir() },
      new Date(at),
    );
    if (!planned.ok) return planned;
    return {
      ok: true as const,
      plan: planned.plan,
      workspace: found.plan.workspace,
      project: found.project,
    };
  };
  return {
    async check(a, who) {
      const at = Number(a.at) || d.now();
      const seen = await look(a, who?.project ?? str(a.project), at);
      if (!seen.ok) return failed(seen);
      const { plan, workspace } = seen;
      const fingerprint = digest(plan);
      if (a.fingerprint && a.fingerprint !== fingerprint)
        return failed({
          code: "changed",
          detail: "the image or the tags changed since the card; ask again",
        });
      const { service, stack } = plan.target;
      const vars = { service, stack, project: workspace };
      const id = "image_rollback_keep";
      return {
        ok: true,
        args: {
          service: `${stack}/${service}`,
          ...(seen.project ? { project: seen.project } : {}),
          at,
          fingerprint,
        },
        summary: `keep ${service}'s current image (${stack}, ${workspace}) as a rollback image`,
        params: vars,
        ...reviewLines([
          serviceLine(id, vars),
          line(`Image it runs: ${short(plan.image)}`, `ap.det.${id}.image`, {
            image: short(plan.image),
          }),
          line(`New tag: ${plan.tag}`, `ap.det.${id}.tag`, { tag: plan.tag }),
          line(
            `Nothing restarts. Den keeps the newest ${KEEP} rollback images of ${service}.`,
            `ap.det.${id}.keeps`,
            { count: String(KEEP), service },
          ),
          ...plan.removes.map((tag) =>
            line(`Removes: ${tag}`, `ap.det.${id}.removes`, { tag }),
          ),
        ]),
      };
    },
    async run(a) {
      const seen = await look(a, str(a.project), Number(a.at));
      if (!seen.ok) return failed(seen);
      if (digest(seen.plan) !== a.fingerprint)
        return failed({ code: "changed", detail: "ask again" });
      return runKeep(seen.plan, {
        docker: d.docker,
        stateDir: d.stateDir(),
      });
    },
  };
}

export function rehearsalActions(d: RehearsalDeps = live): HeldActions {
  return {
    db_rollback_rehearse: rehearsalAction(d),
    image_rollback_keep: keepAction(d),
  };
}
