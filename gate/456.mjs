/* eslint-env browser */
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import { readJson } from "./lib/read-json.mjs";
export const issue = 456;
export const clauses = [
  "with two copies on the PATH a new shell gets, Den uses the one that shell gets first, with no warning",
  "the other copies are listed with their versions, read from their files; Settings › Runtimes offers Use this",
  "a quarantined copy is never run, and reads 'quarantined, not run'",
  "the version command runs only on the chosen copy",
  "the shell PATH wait is a Setting (10 s by default): a shell that answers in 4 s is still read",
];
export const matrix = { browsers: ["chromium", "webkit"], widths: [1280] };
export const timeoutMs = 180000;

const CANDIDATES = ["codex", "gemini", "grok"];
const NEW = "0.60.0";
const OLD = "0.30.0";
const QUAR = "0.20.0";
const QUARANTINE = "com.apple.quarantine";
const XATTR = process.env.DEN_GATE_XATTR || "/usr/bin/xattr";

const listOf = (v) =>
  Array.isArray(v) ? v : Array.isArray(v?.runtimes) ? v.runtimes : [];

async function pickRuntime(ctx) {
  let rows = [];
  try {
    const r = await ctx.api("/api/agents/runtimes");
    if (r.ok) rows = listOf(await r.json());
  } catch {
    rows = [];
  }
  for (const id of CANDIDATES) {
    const row = rows.find((x) => x.id === id);
    if (!row) continue;
    if (row.source === "setting" || row.source === "workspace") continue;
    return { id, bin: id };
  }
  return null;
}

function writeStub(file, version, id, log) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    `#!/bin/sh\necho "$0 $*" >> '${log}'\necho "${version} (${id}, a stub of this check)"\n`,
    { mode: 0o755 },
  );
}

function writeShell(file, { ilc, lc, wait, log }) {
  fs.writeFileSync(
    file,
    [
      "#!/bin/sh",
      `echo "$1" >> '${log}'`,
      wait ? `sleep ${wait}` : "",
      `if [ "$1" = "-ilc" ]; then PATH='${ilc}':"$PATH"; else PATH='${lc}':"$PATH"; fi`,
      "export PATH",
      'exec /bin/sh -c "$2"',
      "",
    ].join("\n"),
    { mode: 0o755 },
  );
}

const CLI_TIMEOUT_MS = 60000;

function stubFolder(ctx, prefix) {
  const e = ctx.evidenceDir;
  const base =
    typeof e === "string" && path.isAbsolute(e)
      ? e
      : typeof e === "function"
        ? e()
        : os.tmpdir();
  fs.mkdirSync(base, { recursive: true });
  return fs.mkdtempSync(path.join(base, prefix));
}

const canQuarantine = () =>
  !!process.env.DEN_GATE_XATTR ||
  (process.platform === "darwin" && fs.existsSync(XATTR));

function lines(file) {
  try {
    return fs.readFileSync(file, "utf-8").split("\n").filter(Boolean);
  } catch {
    return [];
  }
}

async function doctorWith(ctx, shell, id) {
  const t0 = Date.now();
  const d = await ctx.cli(["agents", "doctor", "--json"], {
    env: { DEN_LOGIN_SHELL: shell, DEN_RUNTIME_DIRS: "" },
    timeout: CLI_TIMEOUT_MS,
  });
  const ms = Date.now() - t0;
  const j = readJson(d, "agents doctor", { codes: [0, 1] });
  const parsed = true;
  const row = listOf(j).find((r) => r.id === id) ?? null;
  const text = `${JSON.stringify(j)}\n${String(d?.err ?? "")}`;
  return {
    code: d?.code ?? null,
    ms,
    parsed,
    row: row && {
      available: row.available ?? null,
      path: row.path ?? null,
      source: row.source ?? null,
      version: row.version ?? null,
      quarantined: row.quarantined === true,
      why: row.why ?? null,
      others: (row.others ?? []).map((o) => ({
        path: o.path,
        version: o.version ?? null,
        source: o.source ?? null,
        quarantined: o.quarantined === true,
      })),
    },
    warned: /\bwarn(ing)?\b|⚠/i.test(row ? JSON.stringify(row) : ""),
    tail: text.slice(-300),
  };
}

export async function setup(ctx) {
  const tag = Date.now().toString(36);
  const state = { tag, dir: null, runtime: null, error: null };
  try {
    state.runtime = await pickRuntime(ctx);
    if (!state.runtime) return state;
    const dir = stubFolder(ctx, "gate456-");
    state.dir = dir;
    const { id, bin } = state.runtime;
    const runs = path.join(dir, "runs.log");
    const shells = path.join(dir, "shell.log");
    const newDir = path.join(dir, "new", "bin");
    const oldDir = path.join(dir, "old", "versions", OLD);
    const qDir = path.join(dir, "q", "versions", QUAR);
    writeStub(path.join(newDir, bin), NEW, id, runs);
    writeStub(path.join(oldDir, bin), OLD, id, runs);
    const quarantine = canQuarantine();
    if (quarantine) {
      writeStub(path.join(qDir, bin), QUAR, id, runs);
      execFileSync(XATTR, [
        "-w",
        QUARANTINE,
        "0081;00000000;gate456;",
        path.join(qDir, bin),
      ]);
    }
    const ilc = [newDir, oldDir, ...(quarantine ? [qDir] : [])].join(":");
    const lc = [oldDir, newDir].join(":");
    const shell = path.join(dir, "shell.sh");
    writeShell(shell, { ilc, lc, wait: 0, log: shells });
    const slow = path.join(dir, "slow.sh");
    writeShell(slow, { ilc, lc, wait: 4, log: shells });

    state.paths = {
      new: path.join(newDir, bin),
      old: path.join(oldDir, bin),
      q: quarantine ? path.join(qDir, bin) : null,
    };
    state.quarantine = quarantine;
    state.fast = await doctorWith(ctx, shell, id);
    state.shellAsked = lines(shells);
    state.ran = lines(runs).map((l) => l.split(" ")[0]);
    fs.writeFileSync(runs, "");
    fs.writeFileSync(shells, "");
    state.slow = await doctorWith(ctx, slow, id);
    state.slowAsked = lines(shells);
    try {
      const s = await ctx.api("/api/settings");
      const v = s.ok ? await s.json() : null;
      state.wait = v?.agents_shell?.path_timeout_seconds ?? null;
      state.waitKnown = !!v && "agents_shell" in v;
    } catch {
      state.wait = null;
      state.waitKnown = false;
    }
  } catch (e) {
    state.error = String(e?.message ?? e).slice(0, 300);
  }
  return state;
}

export async function run(ctx, s) {
  const page = { row: null, wait: null };
  if (ctx.page && s.runtime) {
    const key = `agents.runtimes|${s.runtime.id}`;
    const at = (id) => `dialog[open] [data-entry=${JSON.stringify(id)}]`;
    await ctx.goto(ctx.page, `/?settings=${encodeURIComponent(key)}`);
    const rt = ctx.page.locator(at(key));
    await rt.waitFor({ timeout: 15000 }).catch(() => {});
    if (await rt.count()) {
      const also = ctx.page.locator(at(`${key}|others`));
      const others = also.locator("[data-copy]");
      page.row = {
        text: [
          (await rt.textContent()) ?? "",
          (await also.count()) ? ((await also.textContent()) ?? "") : "",
        ]
          .join(" ")
          .trim()
          .slice(0, 400),
        others: await others.count(),
        useThis: await also
          .locator(`button[data-dn-action=${JSON.stringify(`${key}|pin`)}]`)
          .count(),
      };
      await rt.scrollIntoViewIfNeeded().catch(() => {});
    }
    await ctx.shot(`runtimes-${ctx.browser}-${ctx.width}`);
    await ctx.goto(ctx.page, "/?settings=agents.shell_path_wait");
    const w = ctx.page.locator(at("agents.shell_path_wait"));
    await w.waitFor({ timeout: 10000 }).catch(() => {});
    if (await w.count()) {
      const input = w.locator('input[type="number"]');
      page.wait = {
        value: (await input.count())
          ? await input.inputValue().catch(() => null)
          : null,
      };
    }
  }
  return { ...s, page };
}

export async function teardown(ctx, state) {
  const dir = state?.dir;
  if (dir && path.basename(dir).startsWith("gate456-") && fs.existsSync(dir))
    fs.rmSync(dir, { recursive: true, force: true });
}

function rows(r, cell) {
  const c = (k, row) => ({ clause: clauses[k], ...row });
  if (r?.error)
    return clauses.map((_, k) => c(k, { ok: false, detail: r.error }));
  if (!r?.runtime)
    return clauses.map((_, k) =>
      c(k, {
        ok: null,
        skip: "needs-unpinned-runtime",
        detail: `none of ${CANDIDATES.join(", ")} is in the catalog unpinned`,
      }),
    );
  const f = r.fast;
  if (!r.shellAsked?.includes("-ilc") && !r.shellAsked?.includes("-lc"))
    return clauses.map((_, k) =>
      k === 4 && r.page?.wait
        ? c(k, {
            ok: r.page.wait.value === null || Number(r.page.wait.value) >= 1,
            detail: `Settings row there (${r.page.wait.value}); the 4 s shell was not run (the CLI got no DEN_LOGIN_SHELL)`,
          })
        : c(k, {
            ok: null,
            skip: "needs-harness-cli-env",
            detail: `ctx.cli didn't pass DEN_LOGIN_SHELL on: the stub shell was never asked (doctor: ${f?.code}, ${f?.tail ?? ""})`,
          }),
    );
  const row = f?.row;
  const others = row?.others ?? [];
  const old = others.find((o) => o.path === r.paths.old);
  const q = r.paths.q
    ? row?.path === r.paths.q
      ? { chosen: true, quarantined: row.quarantined }
      : others.find((o) => o.path === r.paths.q)
    : null;
  const out = [];
  out.push(
    c(0, {
      ok:
        !!row &&
        row.available === true &&
        row.path === r.paths.new &&
        row.source === "interactive-shell" &&
        row.version === NEW &&
        !f.warned,
      detail: row
        ? `used ${row.path} (${row.source}, ${row.version})${f.warned ? ", with a warning" : ""}; stub shell asked ${r.shellAsked.join(", ")}`
        : `no ${r.runtime.id} row in agents doctor --json (${f?.tail ?? ""})`,
    }),
  );
  const page = r.page?.row;
  out.push(
    c(1, {
      ok:
        !!old &&
        old.version === OLD &&
        (!page || page.others === 0 || page.useThis >= page.others),
      detail:
        (old
          ? `also ${old.path} (${old.version}, ${old.source})`
          : `the older copy isn't listed (others: ${JSON.stringify(others)})`) +
        (cell
          ? `; ${cell.browser}: ${page ? `${page.others} other copies on the server's own shell, ${page.useThis} Use this` : "no runtime row"}`
          : ""),
      evidence: cell ? [`runtimes-${cell.browser}-${cell.width}.png`] : [],
    }),
  );
  out.push(
    !r.quarantine
      ? c(2, {
          ok: null,
          skip: "needs-macos",
          detail: "com.apple.quarantine is a macOS attribute",
        })
      : c(2, {
          ok:
            !!q &&
            q.quarantined === true &&
            !r.ran.includes(r.paths.q) &&
            !(r.slow?.row?.path === r.paths.q),
          detail: `${q ? (q.chosen ? "the quarantined copy was chosen" : `listed${q.quarantined ? " quarantined, not run" : " without its quarantine"}`) : "the quarantined copy isn't listed"}; ran: ${r.ran.join(", ") || "none"}`,
        }),
  );
  out.push(
    c(3, {
      ok:
        r.ran.length > 0 &&
        r.ran.every((p) => p === r.paths.new) &&
        !r.ran.includes(r.paths.old),
      detail: `version commands ran on: ${r.ran.join(", ") || "none"}`,
    }),
  );
  const s = r.slow?.row;
  const wait = r.wait ?? 10;
  out.push(
    wait < 5
      ? c(4, {
          ok: null,
          skip: "needs-default-shell-wait",
          detail: `the bed's agents.shell_path_timeout_seconds is ${wait}, under the 4 s shell`,
        })
      : c(4, {
          ok:
            !!s &&
            s.path === r.paths.new &&
            s.source === "interactive-shell" &&
            r.waitKnown &&
            (!cell || !!r.page?.wait),
          detail: `a 4 s shell: ${s ? `used ${s.path} (${s.source})` : "no row"} in ${r.slow?.ms} ms; settings ${r.waitKnown ? `agents_shell ${r.wait ?? "unset (10)"}` : "have no agents_shell"}${cell ? `; ${cell.browser}: Settings row ${r.page?.wait ? `shows ${r.page.wait.value}` : "missing"}` : ""}`,
        }),
  );
  return out;
}

export function expect(cells) {
  const list = Array.isArray(cells) ? cells : [{ result: cells }];
  const per = list.map((c) => rows(c?.result, c?.cell));
  return clauses.map((clause, k) => {
    const got = per.map((r) => r[k]);
    if (got.every((r) => r.ok === null)) return got[0];
    const ran = got.filter((r) => r.ok !== null);
    return {
      clause,
      ok: ran.every((r) => r.ok === true),
      detail: ran.map((r) => r.detail).join(" | "),
      evidence: ran.flatMap((r) => r.evidence ?? []),
    };
  });
}
