/* eslint-env node */
import { execFileSync, spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { readJson } from "./lib/read-json.mjs";

export const issue = 3127;
export const items = [3127];
export const clauses = [
  "with no record of who started a renamed project's stack, stack up refuses and changes nothing",
  "with that record, stack up under the new name, asks which data to use and changes nothing until told, then stops the old containers and reads the same database rows",
];
export const timeoutMs = 900000;

const OLD = "gate3127-old";
const NEW = "gate3127-new";
const SHOP = "gate3127-shop";
const ORG = "gate3127";
const DOMAIN = "gate3127.localhost";
const EDGE = `${ORG}-edge`;
const WEB = "traefik:v3.7.17";
const ROWS = "1|alpha\n2|beta\n3|gamma";
const project = (ws) => `${SHOP}-${ws}`;

const git = (cwd, ...args) =>
  execFileSync(
    "git",
    [
      "-c",
      "user.name=gate",
      "-c",
      "user.email=gate@example.invalid",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { cwd, stdio: "pipe" },
  );

function remote(root, manifest) {
  const dir = path.join(root, SHOP);
  fs.mkdirSync(dir, { recursive: true });
  const files = {
    "docker-compose.yml": `services:
  web:
    image: ${WEB}
    command:
      - --entrypoints.web.address=:80
  db:
    image: postgres:16
    environment:
      POSTGRES_HOST_AUTH_METHOD: trust
    volumes:
      - data:/var/lib/postgresql/data
volumes:
  data: {}
`,
    [manifest]: `version: 1
name: ${SHOP}
compose:
  files: [docker-compose.yml]
  routes:
    app: web:80
entrypoint: web
services:
  web: {}
`,
  };
  for (const [file, text] of Object.entries(files))
    fs.writeFileSync(path.join(dir, file), text);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "sample");
  return `file://${dir}`;
}

const cli = (d, cwd, ...args) => {
  const r = spawnSync(path.join(d.o.bed, "bin/den-gate"), args, {
    cwd,
    env: d.o.env,
    encoding: "utf8",
    timeout: 300000,
    input: "",
  });
  return { code: r.status, said: `${r.stdout}${r.stderr}`.slice(-1500) };
};

const docker = (...args) =>
  execFileSync("docker", args, { encoding: "utf8", timeout: 120000 }).trim();

const quiet = (...args) =>
  spawnSync("docker", args, { encoding: "utf8", timeout: 30000 });

const containers = (ws) =>
  docker(
    "ps",
    "-aq",
    "--filter",
    `label=com.docker.compose.project=${project(ws)}`,
  )
    .split("\n")
    .filter(Boolean)
    .sort();

function sql(ws, query) {
  const db = `${project(ws)}-db-1`;
  docker(
    "exec",
    db,
    "sh",
    "-c",
    "until pg_isready -q -h 127.0.0.1 -U postgres; do sleep 1; done",
  );
  return docker("exec", db, "psql", "-U", "postgres", "-tA", "-c", query);
}

const rows = (ws) => sql(ws, "select id, note from kept order by id");

function rename(d) {
  const file = path.join(d.o.bed, "config", "local", "workspaces.yml");
  const key = new RegExp(`^(\\s*(?:- )?|focus: )${OLD}(:?)$`, "gm");
  fs.writeFileSync(
    file,
    fs.readFileSync(file, "utf8").replace(key, `$1${NEW}$2`),
  );
}

const lines = (...args) =>
  docker(...args)
    .split("\n")
    .filter(Boolean)
    .sort();

function made(ws) {
  const label = `label=com.docker.compose.project=${project(ws)}`;
  const ids = containers(ws);
  return {
    containers: ids.length
      ? lines(
          "inspect",
          "-f",
          "{{.Id}} {{.State.Status}} {{.State.StartedAt}}",
          ...ids,
        )
      : [],
    networks: lines("network", "ls", "-q", "--filter", label),
    volumes: lines("volume", "ls", "-q", "--filter", label),
  };
}

export const snapshot = (edgeDir) => ({
  old: made(OLD),
  added: made(NEW),
  routes: fs
    .readdirSync(path.join(edgeDir, "dynamic"))
    .filter((f) => f.includes(SHOP))
    .sort()
    .map((f) => [f, fs.readFileSync(path.join(edgeDir, "dynamic", f), "utf8")]),
});

export async function setup(ctx) {
  if (!ctx.den2) return { skip: "needs-den2" };
  const den = await ctx.den2({ product: { testInstall: true } });
  let outside;
  try {
    const edgeDir = path.join(den.o.bed, "shared-edge");
    const root = den.o.bed;
    const bin = path.join(root, "bin", den.o.productName);
    if (!fs.existsSync(bin)) fs.symlinkSync("den-gate", bin);
    fs.appendFileSync(
      path.join(root, "config", `${den.o.productName}.yml`),
      [
        "edge:",
        `  org: ${ORG}`,
        `  domain: ${DOMAIN}`,
        "  tls: none",
        `  state_dir: ${edgeDir}`,
        "",
      ].join("\n"),
    );
    outside = fs.mkdtempSync(path.join(os.tmpdir(), "gate-3127-outside-"));
    const s = { den, edgeDir, outside };
    const repo = remote(
      path.join(root, "remotes"),
      `.${den.o.productName}.yml`,
    );
    s.added = readJson(
      den.cli(["repo", "add", repo, "-w", OLD, "--json"], { timeout: 120000 }),
      "repo add",
    );
    s.edgeUp = cli(den, outside, "edge", "up");
    return s;
  } catch (e) {
    if (outside) fs.rmSync(outside, { recursive: true, force: true });
    await den.close();
    throw e;
  }
}

export async function run(ctx, s) {
  if (s.skip) return { skip: s.skip };
  const { den, edgeDir, outside } = s;
  const out = { edgeUp: s.edgeUp.code };
  out.first = cli(den, outside, "stack", "up", SHOP, "-w", OLD);
  if (out.first.code !== 0) return out;
  sql(OLD, "create table kept (id int primary key, note text)");
  sql(OLD, "insert into kept values (1,'alpha'),(2,'beta'),(3,'gamma')");
  out.before = rows(OLD);
  rename(den);

  const record = path.join(edgeDir, "stacks", project(OLD), "owners.json");
  const kept = fs.readFileSync(record, "utf8");
  fs.rmSync(record);
  const untouched = snapshot(edgeDir);
  const refused = cli(den, outside, "stack", "up", SHOP, "-w", NEW);
  out.refused = {
    code: refused.code,
    as: refused.said.includes("stack_takeover.route_held"),
    same: JSON.stringify(snapshot(edgeDir)) === JSON.stringify(untouched),
    rows: rows(OLD),
    said: refused.said,
  };

  fs.writeFileSync(record, kept);
  const up = ["stack", "up", SHOP, "-w", NEW];
  const unasked = snapshot(edgeDir);
  const question = cli(den, outside, ...up);
  const asked =
    question.code !== 0 &&
    question.said.includes("stack_takeover.choice_needed");
  const waited = JSON.stringify(snapshot(edgeDir)) === JSON.stringify(unasked);
  const taken = asked
    ? cli(den, outside, ...up, "--use-volumes-of", OLD)
    : question;
  out.taken = {
    asked,
    waited,
    question: question.said,
    code: taken.code,
    old: containers(OLD),
    rows: taken.code === 0 ? rows(NEW) : null,
    said: taken.said,
  };
  return out;
}

export function expect(result) {
  const r = result ?? {};
  if (r.skip)
    return clauses.map((clause) => ({ clause, ok: null, skip: r.skip }));
  const row = (clause, ok, seen) => ({
    clause,
    ok: !!ok,
    detail: JSON.stringify(seen ?? null),
  });
  const { refused: no, taken: yes } = r;
  return [
    row(
      clauses[0],
      r.before === ROWS &&
        no &&
        no.code !== 0 &&
        no.as &&
        no.same &&
        no.rows === ROWS,
      { first: r.first, before: r.before, refused: no },
    ),
    row(
      clauses[1],
      yes &&
        yes.asked &&
        yes.waited &&
        yes.code === 0 &&
        yes.old.length === 0 &&
        yes.rows === ROWS,
      { before: r.before, taken: yes },
    ),
  ];
}

export async function teardown(ctx, s) {
  if (!s?.den) return;
  try {
    const left = [...containers(OLD), ...containers(NEW)];
    if (left.length) quiet("rm", "-f", ...left);
    quiet("rm", "-f", EDGE);
    for (const ws of [OLD, NEW]) {
      quiet("network", "rm", `${project(ws)}_default`);
      quiet("volume", "rm", `${project(ws)}_data`);
    }
    quiet("network", "rm", EDGE);
    fs.rmSync(s.outside, { recursive: true, force: true });
  } finally {
    await s.den.close();
  }
}
