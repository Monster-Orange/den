import * as fs from "node:fs";
import * as path from "node:path";
import type { Docker } from "./docker.js";
import { runningService, type RehearsalTarget } from "./inspect.js";
import { refuse, type Planned } from "./plan.js";

export const KEEP = 3;

export interface KeptImage {
  key: string;
  tag: string;
  image: string;
}

export interface KeepPlan {
  target: RehearsalTarget;
  image: string;
  tag: string;
  removes: string[];
}

export interface KeepResult {
  ok: boolean;
  code?: string;
  tag?: string;
  image?: string;
  removed?: string[];
  notRemoved?: { tag: string; code: string }[];
}

export interface KeepDeps {
  docker: Docker;
  stateDir: string;
}

const journalFile = (stateDir: string) =>
  path.join(stateDir, "rollback-images.json");

function readJournal(stateDir: string): KeptImage[] {
  try {
    return JSON.parse(fs.readFileSync(journalFile(stateDir), "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
}

function writeJournal(stateDir: string, list: KeptImage[]): void {
  const file = journalFile(stateDir);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(list, null, 2), {
    mode: 0o600,
  });
  fs.renameSync(`${file}.tmp`, file);
}

const keyOf = (t: RehearsalTarget) => `${t.composeProject}/${t.service}`;

const repositoryOf = (t: RehearsalTarget, imageName: string): string => {
  const name = imageName.replace(/@.*$/, "").replace(/:[^/:]*$/, "");
  return !name || name === "sha256" ? `${t.composeProject}-${t.service}` : name;
};

const stamp = (d: Date) => {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}`;
};

async function idOf(docker: Docker, ref: string): Promise<string | null> {
  const r = await docker(["image", "inspect", "--format", "{{.Id}}", ref]);
  return r.code === 0 ? r.out.trim() : null;
}

async function imagesInUse(docker: Docker): Promise<Set<string> | null> {
  const ids = await docker(["ps", "-a", "-q"]);
  if (ids.code !== 0) return null;
  const list = ids.out.split("\n").filter(Boolean);
  if (!list.length) return new Set();
  const r = await docker(["inspect", "--format", "{{.Image}}", ...list]);
  return r.code === 0 ? new Set(r.out.split("\n").filter(Boolean)) : null;
}

export async function planKeep(
  target: RehearsalTarget,
  d: KeepDeps,
  now: Date,
): Promise<Planned<KeepPlan>> {
  const app = await runningService(
    d.docker,
    target.composeProject,
    target.service,
  );
  if (!app) return refuse("not_running", target.service);
  const journal = readJournal(d.stateDir);
  const repository = repositoryOf(target, app.imageName);
  const base = `${repository}:den-rollback-${stamp(now)}`;
  let tag = base;
  for (let n = 2; journal.some((k) => k.tag === tag); n++) tag = `${base}-${n}`;

  const kept: KeptImage[] = [];
  for (const k of journal.filter((k) => k.key === keyOf(target)))
    if ((await idOf(d.docker, k.tag)) === k.image) kept.push(k);
  const used = await imagesInUse(d.docker);
  const removes = kept
    .slice(0, Math.max(0, kept.length - (KEEP - 1)))
    .filter((k) => used && !used.has(k.image))
    .map((k) => k.tag);
  return { ok: true, plan: { target, image: app.image, tag, removes } };
}

export async function runKeep(
  plan: KeepPlan,
  d: KeepDeps,
): Promise<KeepResult> {
  const app = await runningService(
    d.docker,
    plan.target.composeProject,
    plan.target.service,
  );
  if (app?.image !== plan.image) return { ok: false, code: "image_changed" };
  const tagged = await d.docker(["tag", plan.image, plan.tag]);
  if (tagged.code !== 0) return { ok: false, code: "tag_failed" };
  let journal = [
    ...readJournal(d.stateDir),
    { key: keyOf(plan.target), tag: plan.tag, image: plan.image },
  ];
  writeJournal(d.stateDir, journal);

  const removed: string[] = [];
  const notRemoved: { tag: string; code: string }[] = [];
  for (const tag of plan.removes) {
    const entry = journal.find(
      (k) => k.tag === tag && k.key === keyOf(plan.target),
    );
    const used = await imagesInUse(d.docker);
    let code: string | null = null;
    if (!entry || (await idOf(d.docker, tag)) !== entry.image)
      code = "not_den_tag";
    else if (!used || used.has(entry.image)) code = "in_use";
    else if ((await d.docker(["rmi", tag])).code !== 0) code = "remove_failed";
    if (code) {
      notRemoved.push({ tag, code });
      continue;
    }
    removed.push(tag);
    journal = journal.filter((k) => k !== entry);
    writeJournal(d.stateDir, journal);
  }
  return {
    ok: true,
    tag: plan.tag,
    image: plan.image,
    ...(removed.length ? { removed } : {}),
    ...(notRemoved.length ? { notRemoved } : {}),
  };
}
