import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";

export const FAST_MS = 60_000;
export const ACTIVATE_LIMIT_MS = 180_000;
export const CONTROL_SLOW_MS = 10_000;
const CONTROL_EVERY_MS = 2000;
const HEALTH_EVERY_MS = 1000;
const SAMPLE_CAP_MS = 60_000;
const SHOWN = 20;

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

const readings = (controls) =>
  controls.filter((c) => c.code === 0 || c.ms >= CONTROL_SLOW_MS);

export function judgeActivate({ code, ms, controls }) {
  if (code !== 0)
    return {
      pass: false,
      why: ms >= ACTIVATE_LIMIT_MS ? "never_finished" : "activate_failed",
    };
  if (ms <= FAST_MS) return { pass: true, why: "fast" };
  const seen = readings(controls);
  if (!seen.length) return { pass: false, why: "no_control" };
  return median(seen.map((c) => c.ms)) >= CONTROL_SLOW_MS
    ? { pass: true, why: "slow_machine" }
    : { pass: false, why: "slow_activate" };
}

const SAMPLER = `
const fs = require("fs");
const { spawn } = require("child_process");
const { SAMPLE_CLI: cli, SAMPLE_CWD: cwd, SAMPLE_URL: url, SAMPLE_OUT: out } = process.env;
const write = (r) => fs.appendFileSync(out, JSON.stringify(r) + "\\n");
let id = 0;
const control = () => {
  const n = ++id, start = Date.now();
  write({ k: "controls", n, start });
  const done = (code) => {
    write({ k: "controls", n, start, ms: Date.now() - start, code });
    setTimeout(control, ${CONTROL_EVERY_MS});
  };
  const c = spawn(cli, ["config", "hub.groups"], { cwd, stdio: "ignore", timeout: ${SAMPLE_CAP_MS} });
  c.once("error", () => done(127));
  c.once("exit", (code) => done(code ?? 143));
};
const health = async () => {
  const n = ++id, start = Date.now();
  write({ k: "health", n, start });
  let status = 0;
  try {
    status = (await fetch(url, { signal: AbortSignal.timeout(${SAMPLE_CAP_MS}) })).status;
  } catch {}
  write({ k: "health", n, start, ms: Date.now() - start, status });
  setTimeout(health, ${HEALTH_EVERY_MS});
};
control();
health();
setTimeout(() => process.exit(0), ${ACTIVATE_LIMIT_MS + SAMPLE_CAP_MS});
`;

function samples(file, from, now) {
  const seen = new Map();
  let text = "";
  try {
    text = fs.readFileSync(file, "utf-8");
  } catch {
    text = "";
  }
  for (const line of text.split("\n")) {
    let r;
    try {
      r = JSON.parse(line);
    } catch {
      continue;
    }
    seen.set(r.n, r);
  }
  const out = { controls: [], health: [] };
  for (const { k, n, start, ms, ...rest } of seen.values()) {
    const took = ms ?? now - start;
    if (start + took >= from) out[k].push({ ms: took, ...rest });
  }
  return out;
}

export function startWatch({ bed, env, base }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "g750-watch-"));
  const file = path.join(dir, "samples.jsonl");
  const load = os.loadavg();
  const child = spawn(process.execPath, ["-e", SAMPLER], {
    stdio: "ignore",
    env: {
      ...env,
      SAMPLE_CLI: path.join(bed, "bin", "den-gate"),
      SAMPLE_CWD: bed,
      SAMPLE_URL: `${base}/api/health`,
      SAMPLE_OUT: file,
    },
  });
  child.on("error", () => {});
  return {
    stop(from) {
      child.kill();
      const got = samples(file, from, Date.now());
      fs.rmSync(dir, { recursive: true, force: true });
      return { ...got, load };
    },
  };
}

const list = (xs) =>
  xs
    .slice(-SHOWN)
    .map((x) => x.ms)
    .join(",") || "none";

export const activateLine = (a) =>
  `activate ms=${a.ms} code=${a.code} why=${a.why}; control config hub.groups ms=${list(a.controls)} (slow from ${CONTROL_SLOW_MS}); health ms=${list(a.health)}; load=${a.load.map((n) => n.toFixed(1)).join(",") || "none"}`;
