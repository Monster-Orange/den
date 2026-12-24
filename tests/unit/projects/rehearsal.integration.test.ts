/**
 * @jest-environment node
 */
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { spawnSync } from "child_process";
import * as crypto from "crypto";
import * as fs from "fs";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import { dockerCli } from "../../../src/projects/rehearsal/docker.js";
import { planKeep, runKeep } from "../../../src/projects/rehearsal/keep.js";
import {
  planRehearsal,
  type RehearsalTarget,
} from "../../../src/projects/rehearsal/plan.js";
import { runRehearsal } from "../../../src/projects/rehearsal/run.js";
import {
  dockerOk,
  dockerPull,
  dockerShareTmp,
} from "../edge/helpers/docker-edge.js";

const tag = `${process.pid}-${crypto.randomBytes(3).toString("hex")}`;
const PROJECT = `t3401-${tag}`;
const IMAGE = `${PROJECT}-api`;
const POSTGRES = "postgres:16";
const maybe = dockerOk() ? it : it.skip;
const BOUND_MS = 120_000;
let dir = "";
let repo = "";
let stateDir = "";

function docker(...args: string[]): string {
  const r = spawnSync("docker", args, {
    encoding: "utf-8",
    timeout: 120_000,
    killSignal: "SIGKILL",
  });
  if (r.status !== 0) throw new Error(`docker ${args[0]}: ${r.stderr}`);
  return r.stdout.trim();
}

const labels = (service: string) => [
  "--label",
  `com.docker.compose.project=${PROJECT}`,
  "--label",
  `com.docker.compose.service=${service}`,
  "--label",
  `den.stack.owner=${PROJECT}`,
  "--label",
  `com.docker.compose.project.config_files=${path.join(repo, "compose.yml")}`,
];

const target = (): RehearsalTarget => ({
  stack: PROJECT,
  service: "api",
  database: "db",
  composeProject: PROJECT,
  owner: PROJECT,
  composeFile: path.join(repo, "compose.yml"),
  repoPath: repo,
  build: { context: repo, dockerfile: path.join(repo, "Dockerfile") },
});

const rehearsalLeft = () =>
  [
    docker("ps", "-a", "-q", "--filter", "label=den.rehearsal"),
    docker("network", "ls", "-q", "--filter", "label=den.rehearsal"),
    docker("image", "ls", "-q", "--filter", "label=den.rehearsal"),
  ].join("");

const running = () => [
  docker(
    "inspect",
    "--format",
    "{{.Id}} {{.State.StartedAt}}",
    `${PROJECT}-db`,
  ),
  docker(
    "inspect",
    "--format",
    "{{.Id}} {{.State.StartedAt}}",
    `${PROJECT}-api`,
  ),
  docker(
    "exec",
    `${PROJECT}-db`,
    "psql",
    "-U",
    "postgres",
    "-tAc",
    "select string_agg(id::text, ',') from items",
  ),
];

async function rehearse(undo: string) {
  fs.writeFileSync(path.join(repo, "down.sql"), undo);
  const planned = await planRehearsal(
    target(),
    { dump: "dump.sql", apply: ["up.sql"], undo: ["down.sql"] },
    dockerCli,
  );
  if (!planned.ok) throw new Error(`${planned.code} ${planned.detail}`);
  return runRehearsal(planned.plan, { docker: dockerCli, stateDir });
}

jest.setTimeout(300_000);

describe("a rollback rehearsal against a real Docker", () => {
  beforeAll(() => {
    if (!dockerOk()) return;
    dockerPull(POSTGRES);
    dir = dockerShareTmp("rehearsal-");
    repo = path.join(dir, "repo");
    stateDir = path.join(dir, "state");
    fs.mkdirSync(repo, { recursive: true });
    fs.mkdirSync(stateDir);
    fs.writeFileSync(
      path.join(repo, "Dockerfile"),
      `FROM ${POSTGRES}\nENTRYPOINT []\nCMD ["sleep", "infinity"]\n`,
    );
    fs.writeFileSync(
      path.join(repo, "dump.sql"),
      "create table items (id int primary key);\ninsert into items values (1);\n",
    );
    fs.writeFileSync(
      path.join(repo, "up.sql"),
      "alter table items add column name text;\n",
    );
    docker("network", "create", PROJECT);
    docker(
      "run",
      "-d",
      "--name",
      `${PROJECT}-db`,
      "--network",
      PROJECT,
      "--network-alias",
      "db",
      ...labels("db"),
      "-e",
      "POSTGRES_PASSWORD=made-up-password",
      POSTGRES,
    );
    docker("build", "-t", IMAGE, repo);
    docker(
      "run",
      "-d",
      "--name",
      `${PROJECT}-api`,
      "--network",
      PROJECT,
      ...labels("api"),
      "-e",
      "DATABASE_URL=postgres://postgres:made-up-password@db/postgres",
      "--health-cmd",
      'psql "$DATABASE_URL" -c "select id from items"',
      "--health-interval",
      "2s",
      IMAGE,
    );
    docker(
      "exec",
      `${PROJECT}-db`,
      "bash",
      "-c",
      "timeout 90 bash -c 'until pg_isready -h 127.0.0.1; do sleep 0.5; done'",
    );
    docker(
      "exec",
      `${PROJECT}-db`,
      "psql",
      "-U",
      "postgres",
      "-c",
      "create table items (id int primary key); insert into items values (7)",
    );
  });

  afterAll(() => {
    if (!dockerOk()) return;
    spawnSync("docker", ["rm", "-f", "-v", `${PROJECT}-api`, `${PROJECT}-db`], {
      timeout: BOUND_MS,
    });
    spawnSync("docker", ["network", "rm", PROJECT], { timeout: BOUND_MS });
    const tags = spawnSync(
      "docker",
      ["image", "ls", "--format", "{{.Repository}}:{{.Tag}}", IMAGE],
      { timeout: BOUND_MS, encoding: "utf-8" },
    ).stdout;
    for (const t of (tags ?? "").split("\n").filter(Boolean))
      spawnSync("docker", ["rmi", t], { timeout: BOUND_MS });
    fs.rmSync(dir, { recursive: true, force: true });
  });

  maybe("a working undo passes, leaves nothing, touches nothing", async () => {
    const before = running();
    const r = await rehearse("alter table items drop column name;\n");
    expect(r.steps.filter((s) => !s.ok)).toEqual([]);
    expect(r.ok).toBe(true);
    expect(rehearsalLeft()).toBe("");
    expect(running()).toEqual(before);
  });

  maybe("files run as a named owner role the dump needs", async () => {
    fs.writeFileSync(
      path.join(repo, "owned.sql"),
      "create table items (id int primary key);\nALTER TABLE public.items OWNER TO items_owner;\n",
    );
    fs.writeFileSync(
      path.join(repo, "down.sql"),
      "alter table items drop column name;\n",
    );
    const planned = await planRehearsal(
      target(),
      {
        dump: "owned.sql",
        apply: ["up.sql"],
        undo: ["down.sql"],
        role: "items_owner",
      },
      dockerCli,
    );
    if (!planned.ok) throw new Error(planned.code);
    const r = await runRehearsal(planned.plan, {
      docker: dockerCli,
      stateDir,
    });
    expect(r.steps.filter((s) => !s.ok && s.step !== "health")).toEqual([]);
  });

  maybe("a broken undo names the step and leaves nothing", async () => {
    const r = await rehearse("alter table items drop column nosuch;\n");
    expect(r.failed).toBe("undo");
    expect(r.steps.find((s) => s.step === "undo")?.sqlstate).toBe("42703");
    expect(rehearsalLeft()).toBe("");
  });

  maybe("the next start removes a stopped one, and only that", async () => {
    let stopped = false;
    fs.writeFileSync(
      path.join(repo, "down.sql"),
      "alter table items drop column name;\n",
    );
    const planned = await planRehearsal(
      target(),
      { dump: "dump.sql", apply: ["up.sql"], undo: ["down.sql"] },
      dockerCli,
    );
    if (!planned.ok) throw new Error(planned.code);
    await new Promise<void>((resolve) => {
      void runRehearsal(planned.plan, {
        stateDir,
        docker: (args, o) => {
          if (stopped || o?.stdinFile?.endsWith("up.sql")) {
            stopped = true;
            resolve();
            return new Promise(() => {});
          }
          return dockerCli(args, o);
        },
      });
    });
    expect(rehearsalLeft()).not.toBe("");
    const [id] = fs.readdirSync(path.join(stateDir, "rehearsals"));
    const other = `${PROJECT}-other`;
    docker(
      "create",
      "--name",
      other,
      "--label",
      `den.rehearsal=${id}`,
      "--label",
      "den.rehearsal.home=another",
      POSTGRES,
    );
    try {
      let fresh: typeof import("../../../src/projects/rehearsal/run");
      jest.isolateModules(() => {
        fresh = jest.requireActual("../../../src/projects/rehearsal/run");
      });
      await fresh!.sweepRehearsals({ docker: dockerCli, stateDir });
      expect(docker("ps", "-a", "--format", "{{.Names}}")).toContain(other);
    } finally {
      docker("rm", "-f", "-v", other);
    }
    expect(rehearsalLeft()).toBe("");
  });

  maybe("the copy can't reach the host", async () => {
    const listener = net.createServer((c) => c.end());
    await new Promise<void>((r) => listener.listen(0, "0.0.0.0", r));
    const port = (listener.address() as net.AddressInfo).port;
    const hosts = [
      "host.docker.internal",
      ...docker("network", "ls", "-q")
        .split("\n")
        .flatMap((n) =>
          docker(
            "network",
            "inspect",
            "--format",
            "{{range .IPAM.Config}}{{.Gateway}} {{end}}",
            n,
          ).split(" "),
        ),
      ...Object.values(os.networkInterfaces())
        .flatMap((i) => i ?? [])
        .filter((i) => i.family === "IPv4" && !i.internal)
        .map((i) => i.address),
    ].filter((h) => h && !h.includes("<"));
    const probe = (container: string) =>
      hosts.filter(
        (h) =>
          spawnSync(
            "docker",
            [
              "exec",
              container,
              "timeout",
              "3",
              "bash",
              "-c",
              `exec 3<>/dev/tcp/${h}/${port}`,
            ],
            { timeout: 20_000 },
          ).status === 0,
      );
    let reached: string[] | null = null;
    try {
      fs.writeFileSync(
        path.join(repo, "down.sql"),
        "alter table items drop column name;\n",
      );
      const planned = await planRehearsal(
        target(),
        { dump: "dump.sql", apply: ["up.sql"], undo: ["down.sql"] },
        dockerCli,
      );
      if (!planned.ok) throw new Error(planned.code);
      const r = await runRehearsal(planned.plan, {
        stateDir,
        docker: (args, o) => {
          if (args[0] === "inspect" && args[1] === "--format" && !reached)
            reached = probe(args[args.length - 1]!);
          return dockerCli(args, o);
        },
      });
      expect(r.ok).toBe(true);
      expect(reached).toEqual([]);
      if (process.platform === "linux")
        expect(probe(`${PROJECT}-api`).length).toBeGreaterThan(0);
    } finally {
      listener.close();
    }
  });

  maybe("keeping the running image tags it", async () => {
    const d = { docker: dockerCli, stateDir };
    const planned = await planKeep(target(), d, new Date());
    if (!planned.ok) throw new Error(planned.code);
    const r = await runKeep(planned.plan, d);
    expect(r.ok).toBe(true);
    expect(docker("image", "inspect", "--format", "{{.Id}}", r.tag!)).toBe(
      r.image,
    );
  });
});
