import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as http from "node:http";
import * as path from "node:path";

const plan = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function writeJson(file, v) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(v) + "\n", { mode: 0o600, flush: true });
  fs.renameSync(tmp, file);
}

function say(state, extra = {}) {
  writeJson(plan.stateFile, {
    state,
    from: plan.from,
    to: plan.to,
    at: new Date().toISOString(),
    ...extra,
  });
}

function real(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

const ours = (root) =>
  typeof root !== "string" || real(root) === real(plan.root);

function movedPort() {
  try {
    const s = JSON.parse(fs.readFileSync(plan.webState, "utf8"));
    return Number.isInteger(s.port) && ours(s.root) ? s.port : plan.port;
  } catch {
    return plan.port;
  }
}

function infoOn(port) {
  return new Promise((resolve) => {
    const req = http.get(
      { host: "127.0.0.1", port, path: "/api/server-info", timeout: 3000 },
      (res) => {
        let b = "";
        res.on("data", (c) => (b += c));
        res.on("end", () => {
          try {
            const i = res.statusCode === 200 ? JSON.parse(b) : null;
            resolve(i && ours(i.root) ? i : null);
          } catch {
            resolve(null);
          }
        });
      },
    );
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(null));
  });
}

async function info() {
  const moved = movedPort();
  return (
    (moved === plan.port ? null : await infoOn(moved)) ??
    (await infoOn(plan.port))
  );
}

async function upOn(version, notPid, deadline) {
  let last = null;
  while (Date.now() < deadline) {
    const i = await info();
    if (i && i.pid !== notPid) last = i;
    if (i && i.version === version && i.pid !== notPid) return { ok: true, i };
    await sleep(plan.pollMs ?? 1000);
  }
  return { ok: false, last };
}

function onPort(argv) {
  const at = argv.lastIndexOf("--port");
  return at < 0 ? argv : argv.toSpliced(at + 1, 1, String(movedPort()));
}

function run(argv, extraEnv = {}) {
  const r = spawnSync(argv[0], argv.slice(1), {
    cwd: plan.root,
    env: { ...process.env, ...extraEnv },
    encoding: "utf8",
    timeout: 10 * 60_000,
  });
  return {
    code: r.status,
    tail: `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ? String(r.error) : ""}`
      .trim()
      .split("\n")
      .slice(-5)
      .join("\n"),
  };
}

const start = Date.now();
say("watching");
const up = await upOn(plan.to, plan.fromPid, start + plan.waitMs);
if (up.ok) {
  say("good", { pid: up.i.pid });
  process.exit(0);
}

const seen = up.last
  ? `it answered ${up.last.version ?? "?"} (pid ${up.last.pid ?? "?"})`
  : "nothing new answered on its port";
const why = `Den ${plan.to} wasn't up within ${Math.round(plan.waitMs / 1000)} s (${seen})`;
say("rolling_back", { why });
for (const b of plan.backups) {
  if (b.saved) fs.copyFileSync(b.saved, b.path);
  else fs.rmSync(b.path, { force: true });
}
const npm = run(plan.npm);
if (npm.code !== 0) {
  say("rollback_failed", {
    why: `${why}; npm install of ${plan.from} failed: ${npm.tail}`,
  });
  process.exit(1);
}
writeJson(plan.restartMarker.path, {
  ...plan.restartMarker.marker,
  reason: `${why}, so Den rolled back to ${plan.from}`,
  fromVersion: plan.to,
  fromPid: up.last?.pid ?? 0,
  rolledBack: true,
  at: new Date().toISOString(),
});
const before = (await info())?.pid ?? 0;
run(onPort(plan.restart), plan.restartEnv ?? {});
const back = await upOn(plan.from, before, Date.now() + plan.waitMs);
const serving = back.ok ? back.i : await info();
const rolled = serving?.version === plan.from;
say(rolled ? "rolled_back" : "rollback_failed", {
  why,
  ...(rolled ? { pid: serving.pid } : {}),
});
process.exit(rolled ? 0 : 1);
