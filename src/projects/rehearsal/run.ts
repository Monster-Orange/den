import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { getStateDir } from "../../shared/paths.js";
import { dockerCli, type Docker } from "./docker.js";
import { runningService } from "./inspect.js";
import type { RehearsalPlan } from "./plan.js";
import {
  HOME_LABEL,
  homeOf,
  REHEARSAL_LABEL,
  scratchCopy,
  StepFailed,
  type StepResult,
} from "./scratch.js";

const CLEANUP_MS = 60_000;

export interface RehearsalResult {
  ok: boolean;
  failed?: string;
  steps: StepResult[];
}

export interface RunDeps {
  docker: Docker;
  stateDir: string;
  pollMs?: number;
}

const journalDir = (stateDir: string) => path.join(stateDir, "rehearsals");

async function removeAll(
  docker: Docker,
  stateDir: string,
  id: string,
): Promise<{ clean: boolean; found: number }> {
  const filters = [
    "--filter",
    `label=${REHEARSAL_LABEL}=${id}`,
    "--filter",
    `label=${HOME_LABEL}=${homeOf(stateDir)}`,
  ];
  let clean = true;
  let count = 0;
  const kinds: [string[], string[]][] = [
    [
      ["ps", "-a", "--format", "{{.Names}}"],
      ["rm", "-f", "-v"],
    ],
    [
      ["network", "ls", "--format", "{{.Name}}"],
      ["network", "rm"],
    ],
    [["image", "ls", "--format", "{{.Repository}}:{{.Tag}}"], ["rmi"]],
  ];
  for (const [list, remove] of kinds) {
    const found = await docker([...list, ...filters], {
      timeoutMs: CLEANUP_MS,
    });
    if (found.code !== 0) {
      clean = false;
      continue;
    }
    for (const name of found.out.split("\n").filter(Boolean)) {
      count++;
      const gone = await docker([...remove, name], { timeoutMs: CLEANUP_MS });
      if (gone.code !== 0) clean = false;
    }
  }
  return { clean, found: count };
}

export const homeLabel = homeOf;

const active = new Set<string>();
const SWEEP_AGAIN_MS = 5 * 60_000;
let again: NodeJS.Timeout | undefined;

const journalOf = (stateDir: string, id: string) =>
  path.join(journalDir(stateDir), id);

function emptyJournal(stateDir: string, id: string): void {
  const dir = journalOf(stateDir, id);
  for (const f of fs.readdirSync(dir))
    fs.rmSync(path.join(dir, f), { recursive: true, force: true });
}

const closeJournal = (stateDir: string, id: string) =>
  fs.rmSync(journalOf(stateDir, id), { recursive: true, force: true });

function sweepLater(d: RunDeps): void {
  if (again) return;
  again = setTimeout(() => {
    again = undefined;
    sweepRehearsals(d).catch((e: Error) =>
      console.error(`rehearsal clean-up: ${e.message}`),
    );
  }, SWEEP_AGAIN_MS);
  again.unref();
}

export async function sweepRehearsals(d: RunDeps): Promise<void> {
  let ids: string[];
  try {
    ids = fs.readdirSync(journalDir(d.stateDir));
  } catch {
    return;
  }
  for (const id of ids.filter((i) => !active.has(i))) {
    emptyJournal(d.stateDir, id);
    const r = await removeAll(d.docker, d.stateDir, id);
    if (r.clean && !r.found) closeJournal(d.stateDir, id);
    else sweepLater(d);
  }
}

export const sweepAtStart = async () =>
  sweepRehearsals({ docker: dockerCli, stateDir: getStateDir() });

type Step = (label: string, task: () => Promise<void>) => Promise<void>;

async function restore(
  plan: RehearsalPlan,
  d: RunDeps,
  copy: ReturnType<typeof scratchCopy>,
) {
  const { target } = plan;
  const applyFiles: string[] = [];
  const undoFiles: string[] = [];
  const dump = await copy.copy(plan.dump, 0);
  for (const [i, f] of plan.apply.entries())
    applyFiles.push(await copy.copy(f, i + 1));
  for (const [i, f] of plan.undo.entries())
    undoFiles.push(await copy.copy(f, i + 1 + plan.apply.length));
  const app = await runningService(d.docker, target, target.service);
  if (typeof app === "string") throw new StepFailed({ code: app });
  const db = await runningService(d.docker, target, target.database);
  if (typeof db === "string") throw new StepFailed({ code: db });
  if (app.image !== plan.appImage || db.image !== plan.dbImage)
    throw new StepFailed({ code: "image_changed" });
  copy.user.name = db.env.POSTGRES_USER || "postgres";
  copy.user.database = db.env.POSTGRES_DB || copy.user.name;
  await copy.must([
    "network",
    "create",
    "--internal",
    "-o",
    "com.docker.network.bridge.gateway_mode_ipv4=isolated",
    "-o",
    "com.docker.network.bridge.gateway_mode_ipv6=isolated",
    ...copy.labels,
    copy.name("net"),
  ]);
  await copy.start("db", db.image, db, []);
  await copy.wait(
    async () =>
      (
        await copy.call([
          "exec",
          copy.name("db"),
          "pg_isready",
          "-h",
          "127.0.0.1",
          "-U",
          copy.user.name,
        ])
      ).code === 0,
    "database_not_ready",
  );
  await copy.roles(dump, path.dirname(dump), plan.role, app.env);
  await copy.sql(dump);
  return { app, applyFiles, undoFiles };
}

async function runSteps(
  plan: RehearsalPlan,
  d: RunDeps,
  copy: ReturnType<typeof scratchCopy>,
  step: Step,
) {
  const { target } = plan;
  const image = `den-rehearsal/${copy.id}:new`;
  let restored: Awaited<ReturnType<typeof restore>> | undefined;
  let before = "";
  await step("build", async () => {
    const b = target.build!;
    await copy.must([
      "build",
      ...copy.labels,
      "-t",
      image,
      "-f",
      b.dockerfile,
      ...(b.target ? ["--target", b.target] : []),
      b.context,
    ]);
  });
  await step("restore", async () => {
    restored = await restore(plan, d, copy);
  });
  await step("apply", async () => {
    before = await copy.schema();
    for (const f of restored!.applyFiles) await copy.sql(f, plan.role);
  });
  await step("undo", async () => {
    for (const f of restored!.undoFiles) await copy.sql(f, plan.role);
  });
  await step("schema_same", async () => {
    if ((await copy.schema()) !== before)
      throw new StepFailed({ code: "schema_differs" });
  });
  await step("start", async () => {
    await copy.start("app", restored!.app!.image, restored!.app!, [
      "--health-cmd",
      restored!.app!.health!,
      "--health-interval",
      "2s",
      "--health-retries",
      "30",
    ]);
  });
  await step("health", async () => {
    await copy.wait(async () => {
      const state = (
        await copy.must([
          "inspect",
          "--format",
          "{{if .State.Running}}{{.State.Health.Status}}{{else}}exited{{end}}",
          copy.name("app"),
        ])
      ).out.trim();
      if (state === "unhealthy" || state === "exited")
        throw new StepFailed({ code: state });
      return state === "healthy";
    }, "not_healthy");
  });
}

export async function runRehearsal(
  plan: RehearsalPlan,
  d: RunDeps,
): Promise<RehearsalResult> {
  const id = randomBytes(6).toString("hex");
  const work = path.join(journalDir(d.stateDir), id);
  fs.mkdirSync(work, { recursive: true, mode: 0o700 });
  active.add(id);
  const copy = scratchCopy({
    ...d,
    id,
    work,
    repoPath: plan.target.repoPath,
    minutes: plan.minutes,
  });

  const steps: StepResult[] = [];
  let failed: string | undefined;
  const step: Step = async (label, task) => {
    if (failed) return;
    try {
      await task();
      steps.push({ step: label, ok: true });
    } catch (e) {
      failed = label;
      steps.push({
        step: label,
        ok: false,
        ...(e instanceof StepFailed ? e.detail : { code: "error" }),
      });
    }
  };

  try {
    await runSteps(plan, d, copy, step);
  } finally {
    const { clean } = await removeAll(d.docker, d.stateDir, id);
    active.delete(id);
    if (clean && !copy.state.cut) closeJournal(d.stateDir, id);
    else {
      emptyJournal(d.stateDir, id);
      sweepLater(d);
    }
    steps.push({
      step: "cleanup",
      ok: clean,
      ...(clean ? {} : { code: "left_for_next_start" }),
    });
    if (!clean) failed ??= "cleanup";
  }
  return { ok: !failed, ...(failed ? { failed } : {}), steps };
}
