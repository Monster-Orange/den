import { readJson, doctorChecks } from "./lib/read-json.mjs";
export const issue = 503;
export const clauses = [
  "opening terminals up to sessions.max_concurrent (at most 20) and closing them leaves the terminal host's PTY count where it started (±1); the machine's count is logged, not judged, since other programs share the machine",
  "doctor shows the terminal host's PTYs and the machine's",
  "sessions.pty_close_seconds, pty_warn_above and pty_machine_warn_percent are config keys the installed Den reads",
  "the installed @lydell/node-pty is exactly 1.2.0-beta.18, with the lockfile's integrity",
  "a terminal that can't get a PTY is refused with 503 and a reason, never a hang",
  "a terminal past sessions.max_concurrent is refused with 429, code cap and a reason that names the key",
];
export const timeoutMs = 360000;

const N = 20;
const PTY = "1.2.0-beta.18";
const INTEGRITY =
  "sha512-ryy4liRcw6QBBKWDIbJgTW7Pw8NI2xjri/5s/LZg/jJ8ZVg8MgA1xI/vjpT5qTvDvPjUpU5NybJBrKRgK/QvlA==";
const KEYS = [
  "pty_close_seconds",
  "pty_warn_above",
  "pty_machine_warn_percent",
];

function capOf(ctx) {
  const yml = ctx.readBed("den.yml") ?? "";
  const sec = /^sessions:\s*\n((?:[ \t]+.*\n?)*)/m.exec(yml);
  const set = sec && /^[ \t]+max_concurrent:\s*(\d+)/m.exec(sec[1]);
  if (set) return Number(set[1]);
  const cfg =
    ctx.readBed("node_modules/@monster-orange/den/src/shared/den-config.ts") ??
    "";
  const def = /DEFAULT_SESSIONS_MAX_CONCURRENT\s*=\s*(\d+)/.exec(cfg);
  return def ? Number(def[1]) : null;
}

const parse = (b) => {
  if (b && typeof b === "object") return b;
  try {
    return JSON.parse(b);
  } catch {
    return null;
  }
};

function ptyRow(ctx) {
  const r = ctx.cli(["doctor", "--json"]);
  const d = { checks: doctorChecks(r) };
  const checks = Array.isArray(d?.checks) ? d.checks : [];
  const c = checks.find((x) => x?.id === "terminal_host_ptys");
  if (!c) return null;
  const p = c.ptys ?? {};
  return {
    code: c.code ?? null,
    host: typeof p.host === "number" ? p.host : null,
    machineUsed: typeof p.machineUsed === "number" ? p.machineUsed : null,
    machineMax: typeof p.machineMax === "number" ? p.machineMax : null,
  };
}

const opened = [];
let openedIn = null;

const runTag = () =>
  `gate-503-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function closeAll(ctx) {
  while (opened.length) {
    const name = opened.pop();
    try {
      await ctx.cli(
        ["sessions", "kill", name, "--workspace", openedIn, "--grace", "1"],
        { timeout: 20000 },
      );
    } catch {
      /* empty */
    }
  }
}

export async function setup(ctx) {
  const list = parse((await ctx.fetch("/api/sessions")).body);
  const ws = (list?.workspaces ?? []).filter(Boolean)[0] ?? null;
  return { ws, before: ptyRow(ctx), cap: capOf(ctx) };
}

export async function run(ctx, state) {
  const out = {
    ws: state.ws,
    before: state.before,
    cap: state.cap,
    opened: 0,
    closed: 0,
  };
  if (!state.ws) return { ...out, skipped: "needs-project" };
  const tries = state.cap != null && state.cap < N ? state.cap + 1 : N;
  const tag = runTag();
  openedIn = state.ws;
  for (let i = 0; i < tries; i++) {
    const name = `${tag}-${i}`;
    const r = await ctx.cli(
      [
        "sessions",
        "start",
        "--workspace",
        state.ws,
        "--name",
        name,
        "--json",
        "--",
        "sleep",
        "900",
      ],
      { timeout: 30000 },
    );
    const started =
      r?.code === 0 ? (readJson(r, "sessions start").session ?? null) : null;
    if (r?.code !== 0 || !started?.name) {
      const said = String(r?.err ?? "").trim();
      out.openError = {
        exit: r?.code ?? null,
        cap: /sessions\.max_concurrent/.test(said),
        error: said.slice(0, 300),
      };
      ctx.log?.(
        `refused after ${out.opened}: ${JSON.stringify(out.openError)}`,
      );
      break;
    }
    opened.push(name);
    out.opened++;
  }
  out.during = ptyRow(ctx);
  const n = opened.length;
  await closeAll(ctx);
  out.closed = n;
  const start = state.before?.host ?? 0;
  await ctx.until(async () => {
    const r = ptyRow(ctx);
    return r?.host !== null && r?.host !== undefined && r.host <= start + 1;
  }, 60000);
  out.after = ptyRow(ctx);
  const pty = parse(ctx.readBed("node_modules/@lydell/node-pty/package.json"));
  const lock = parse(ctx.readBed("package-lock.json"));
  out.pty = {
    version: pty?.version ?? null,
    lockVersion:
      lock?.packages?.["node_modules/@lydell/node-pty"]?.version ?? null,
    integrity:
      lock?.packages?.["node_modules/@lydell/node-pty"]?.integrity ?? null,
  };
  const cfg =
    ctx.readBed("node_modules/@monster-orange/den/src/shared/den-config.ts") ??
    "";
  out.keys = Object.fromEntries(KEYS.map((k) => [k, cfg.includes(`"${k}"`)]));
  ctx.log?.(
    `PTYs (cap ${state.cap}): before ${JSON.stringify(state.before)}; with ${n} open ${JSON.stringify(out.during)}; after ${JSON.stringify(out.after)}`,
  );
  ctx.log?.(
    `machine ${state.before?.machineUsed} → ${out.after?.machineUsed} (logged, not judged)`,
  );
  return out;
}

export async function teardown(ctx) {
  await closeAll(ctx);
}

export function expect(r) {
  const res = r ?? {};
  const rows = [];
  const b = res.before;
  const a = res.after;
  const d = res.during;
  const e = res.openError;
  const capRefusal = !!e && e.exit === 1 && e.cap === true;
  if (res.skipped) {
    rows.push({ clause: clauses[0], ok: null, skip: res.skipped });
  } else if (res.opened === 0) {
    rows.push({
      clause: clauses[0],
      ok: null,
      skip: "needs-terminal",
      detail: `no terminal opened through \`sessions start\` (${JSON.stringify(e ?? null)})`,
    });
  } else {
    const opened = res.opened >= 2 && (res.opened === N || capRefusal);
    const hostBack = b?.host != null && a?.host != null && a.host <= b.host + 1;
    const counted =
      d?.host != null && b?.host != null && d.host >= b.host + res.opened - 1;
    rows.push({
      clause: clauses[0],
      ok: opened && counted && hostBack,
      evidence: ["503-log.txt"],
      ...(opened && counted && hostBack ? {} : {}),
      detail: `opened ${res.opened} (cap ${res.cap})${e ? ` (then refused, exit ${e.exit}${e.cap ? ", names sessions.max_concurrent" : ""})` : ""}; host ${b?.host} → ${d?.host} → ${a?.host}; machine ${b?.machineUsed} → ${a?.machineUsed}`,
    });
  }
  const row = a ?? b;
  rows.push({
    clause: clauses[1],
    ok: !!row && row.host !== null && row.machineUsed !== null,
    ...(row && row.host !== null && row.machineUsed !== null
      ? {}
      : {
          detail: `doctor's Terminals row: ${row ? `${row.code}, host ${row.host}, machine ${row.machineUsed} of ${row.machineMax}` : "missing"}`,
        }),
  });
  const keys = res.keys ?? {};
  rows.push({
    clause: clauses[2],
    ok: KEYS.every((k) => keys[k] === true),
    ...(KEYS.every((k) => keys[k] === true)
      ? {}
      : { detail: `keys read: ${JSON.stringify(keys)}` }),
  });
  const p = res.pty ?? {};
  const ptyOk =
    p.version === PTY && p.lockVersion === PTY && p.integrity === INTEGRITY;
  rows.push({
    clause: clauses[3],
    ok: ptyOk,
    ...(ptyOk
      ? {}
      : {
          detail: `installed ${p.version}, lock ${p.lockVersion}, integrity ${p.integrity === INTEGRITY ? "matches" : "differs"}`,
        }),
  });
  rows.push({ clause: clauses[4], ok: null, skip: "needs-pty-limit" });
  rows.push({
    clause: clauses[5],
    ok: null,
    skip: "person",
    detail: `the page's terminal route is the person's own; at the cap the CLI ${capRefusal ? "refused, naming sessions.max_concurrent" : `said ${JSON.stringify(e ?? null)}`}`,
  });
  return rows;
}
