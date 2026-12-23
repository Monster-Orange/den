/**
 * @jest-environment node
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  planRehearsal,
  type RehearsalTarget,
} from "../../../src/projects/rehearsal/plan";
import {
  runRehearsal,
  sweepRehearsals,
} from "../../../src/projects/rehearsal/run";
import { planKeep, runKeep } from "../../../src/projects/rehearsal/keep";
import { fakeDocker } from "./helpers/rehearsal-docker";

let root: string;
let repo: string;
let outside: string;
let stateDir: string;

const write = (file: string, body: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
};

const target = (): RehearsalTarget => ({
  stack: "shop",
  service: "api",
  database: "db",
  composeProject: "shop-main",
  repoPath: repo,
  build: { context: repo, dockerfile: path.join(repo, "Dockerfile") },
});

const input = () => ({
  dump: "db/dump.sql",
  apply: ["db/up.sql"],
  undo: ["db/down.sql"],
});

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "rehearsal-"));
  repo = path.join(root, "repo");
  outside = path.join(root, "outside");
  stateDir = path.join(root, "state");
  write(path.join(repo, "Dockerfile"), "FROM scratch\n");
  write(path.join(repo, "db/dump.sql"), "create table items (id int);\n");
  write(path.join(repo, "db/up.sql"), "alter table items add name text;\n");
  write(path.join(repo, "db/down.sql"), "alter table items drop name;\n");
  write(path.join(outside, "x.sql"), "select 1;\n");
  fs.mkdirSync(stateDir);
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

async function planned(docker = fakeDocker()) {
  const p = await planRehearsal(target(), input(), docker.run);
  if (!p.ok) throw new Error(p.code);
  return { docker, plan: p.plan };
}

const stepsOf = (r: { steps: { step: string; ok: boolean }[] }) =>
  r.steps.map((s) => [s.step, s.ok]);

describe("rehearsal", () => {
  test("a working undo passes every step and leaves nothing", async () => {
    const { docker, plan } = await planned();
    const r = await runRehearsal(plan, { docker: docker.run, stateDir });
    expect(r.ok).toBe(true);
    expect(stepsOf(r)).toEqual(
      [
        "build",
        "restore",
        "apply",
        "undo",
        "schema_same",
        "start",
        "health",
        "cleanup",
      ].map((s) => [s, true]),
    );
    expect(docker.rehearsalLeftovers()).toEqual([]);
    expect(fs.readdirSync(path.join(stateDir, "rehearsals"))).toEqual([]);
  });

  test("a broken undo names the step and leaves nothing", async () => {
    const { docker, plan } = await planned(
      fakeDocker({ failSql: "drop name" }),
    );
    const r = await runRehearsal(plan, { docker: docker.run, stateDir });
    expect(r.ok).toBe(false);
    expect(r.failed).toBe("undo");
    expect(r.steps.find((s) => s.step === "undo")?.sqlstate).toBe("42601");
    expect(docker.rehearsalLeftovers()).toEqual([]);
  });

  test("an undo that leaves the schema changed fails schema_same", async () => {
    const { docker, plan } = await planned(fakeDocker({ schemaDrifts: true }));
    const r = await runRehearsal(plan, { docker: docker.run, stateDir });
    expect(r.failed).toBe("schema_same");
    expect(docker.rehearsalLeftovers()).toEqual([]);
  });

  test("no answer or argument carries the database password", async () => {
    const { docker, plan } = await planned(
      fakeDocker({ failSql: "drop name" }),
    );
    const r = await runRehearsal(plan, { docker: docker.run, stateDir });
    expect(JSON.stringify([r, plan, docker.argv()])).not.toContain("s3cret");
  });

  test("the next start removes what a stopped rehearsal left, only that", async () => {
    const docker = fakeDocker({ hangAt: "up.sql" });
    const { plan } = await planned(docker);
    void runRehearsal(plan, { docker: docker.run, stateDir });
    await docker.hung;
    expect(docker.rehearsalLeftovers().length).toBeGreaterThan(0);
    const [id] = fs.readdirSync(path.join(stateDir, "rehearsals"));
    docker.addContainer("other-den", {
      "den.rehearsal": id!,
      "den.rehearsal.home": "another",
    });
    await sweepRehearsals({ docker: docker.run, stateDir });
    expect(docker.rehearsalLeftovers()).toEqual(["other-den"]);
    expect(docker.containers()).toEqual(
      expect.arrayContaining(["shop-main-api-1", "shop-main-db-1"]),
    );
  });

  test("the build gets none of the service's passwords or settings", async () => {
    const { docker, plan } = await planned();
    await runRehearsal(plan, { docker: docker.run, stateDir });
    const builds = docker.envs().filter((c) => c.args[0] === "build");
    expect(builds).toHaveLength(1);
    expect(builds[0]!.env).toEqual({});
    expect(builds[0]!.args).not.toContain("--build-arg");
    expect(JSON.stringify(builds)).not.toMatch(/s3cret|DATABASE_URL|POSTGRES_/);
  });

  test.each([
    ["a path outside the project", "../outside/x.sql"],
    ["an absolute path outside", "/etc/hosts"],
    ["a link that leads outside", "db/link.sql"],
  ])("%s is refused before anything starts", async (_n, dump) => {
    fs.symlinkSync(path.join(outside, "x.sql"), path.join(repo, "db/link.sql"));
    const docker = fakeDocker();
    const p = await planRehearsal(target(), { ...input(), dump }, docker.run);
    expect(p).toMatchObject({ ok: false, code: "outside_project" });
    expect(docker.writes()).toEqual([]);
  });

  test("a file changed after the card is refused", async () => {
    const { docker, plan } = await planned();
    write(path.join(repo, "db/up.sql"), "drop table items;\n");
    const r = await runRehearsal(plan, { docker: docker.run, stateDir });
    expect(r.failed).toBe("restore");
    expect(r.steps.find((s) => !s.ok)?.code).toBe("file_changed");
    expect(docker.rehearsalLeftovers()).toEqual([]);
  });

  test("the running stack is never written to", async () => {
    const { docker, plan } = await planned();
    const before = docker.snapshot();
    await runRehearsal(plan, { docker: docker.run, stateDir });
    expect(docker.snapshot()).toEqual(before);
    expect(
      docker
        .writes()
        .filter((a) => a.some((x) => /^(c-api|c-db|shop-main)/.test(x))),
    ).toEqual([]);
    expect(docker.argv().some((a) => a.includes("-p"))).toBe(false);
    expect(docker.argv().some((a) => a.includes("--publish"))).toBe(false);
  });

  test("a service with no health check is refused", async () => {
    const docker = fakeDocker({ noHealth: true });
    const p = await planRehearsal(target(), input(), docker.run);
    expect(p).toMatchObject({ ok: false, code: "no_health_check" });
  });
});

describe("keeping the rollback image", () => {
  const deps = (docker: ReturnType<typeof fakeDocker>) => ({
    docker: docker.run,
    stateDir,
  });
  const at = (minute: number) => new Date(2026, 11, 22, 20, minute);
  const tagAt = (minute: number) =>
    `shop-main-api:den-rollback-20261222-200${minute}`;

  async function keep(docker: ReturnType<typeof fakeDocker>, minute: number) {
    docker.redeploy(`sha256:v${minute}`);
    const p = await planKeep(target(), deps(docker), at(minute));
    if (!p.ok) throw new Error(p.code);
    return { plan: p.plan, result: await runKeep(p.plan, deps(docker)) };
  }

  test("tags the running image and names both", async () => {
    const docker = fakeDocker();
    expect((await keep(docker, 5)).result).toEqual({
      ok: true,
      tag: tagAt(5),
      image: "sha256:v5",
    });
    expect(docker.writes()).toEqual([["tag", "sha256:v5", tagAt(5)]]);
  });

  test("an image changed after the card is refused", async () => {
    const docker = fakeDocker();
    const p = await planKeep(target(), deps(docker), at(1));
    if (!p.ok) throw new Error(p.code);
    docker.redeploy("sha256:newer");
    expect(await runKeep(p.plan, deps(docker))).toEqual({
      ok: false,
      code: "image_changed",
    });
    expect(docker.writes()).toEqual([]);
  });

  test("keeps the newest 3 and names the one it removes, after tagging", async () => {
    const docker = fakeDocker();
    for (const m of [1, 2, 3])
      expect((await keep(docker, m)).plan.removes).toEqual([]);
    const fourth = await keep(docker, 4);
    expect(fourth.plan.removes).toEqual([tagAt(1)]);
    expect(fourth.result.removed).toEqual([tagAt(1)]);
    expect(docker.tags()).toEqual([tagAt(2), tagAt(3), tagAt(4)]);
    expect(
      docker
        .writes()
        .slice(-2)
        .map((a) => a[0]),
    ).toEqual(["tag", "rmi"]);
  });

  test("removes only tags it made itself", async () => {
    const docker = fakeDocker();
    docker.retag("shop-main-api:den-rollback-20200101-0000", "sha256:hand");
    for (const m of [1, 2, 3]) await keep(docker, m);
    docker.retag(tagAt(1), "sha256:moved");
    expect((await keep(docker, 4)).plan.removes).toEqual([]);
    expect(docker.tags()).toContain("shop-main-api:den-rollback-20200101-0000");
    expect(docker.tags()).toContain(tagAt(1));
  });

  test("never removes an image a container uses, stopped ones too", async () => {
    const docker = fakeDocker();
    for (const m of [1, 2, 3]) await keep(docker, m);
    docker.stoppedContainer("sha256:v1");
    const fourth = await keep(docker, 4);
    expect(fourth.plan.removes).toEqual([]);
    expect(docker.tags()).toContain(tagAt(1));
  });

  test("an image taken into use after the card is left", async () => {
    const docker = fakeDocker();
    for (const m of [1, 2, 3]) await keep(docker, m);
    docker.redeploy("sha256:v4");
    const p = await planKeep(target(), deps(docker), at(4));
    if (!p.ok) throw new Error(p.code);
    docker.stoppedContainer("sha256:v1");
    expect(await runKeep(p.plan, deps(docker))).toMatchObject({
      ok: true,
      notRemoved: [{ tag: tagAt(1), code: "in_use" }],
    });
  });

  test("a failed removal still keeps the new tag and says so", async () => {
    const docker = fakeDocker({ failRmi: true });
    for (const m of [1, 2, 3]) await keep(docker, m);
    expect((await keep(docker, 4)).result).toMatchObject({
      ok: true,
      tag: tagAt(4),
      notRemoved: [{ tag: tagAt(1), code: "remove_failed" }],
    });
    expect(docker.tags()).toContain(tagAt(4));
  });
});
