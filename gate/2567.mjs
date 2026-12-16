import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

export const issue = 2567;
export const items = [2567];
export const clauses = [
  "with 300 other installs registered, a running agent restarts and comes back",
  "its settings file stays far below the runtime's 2 MiB limit, and does not grow with the install count",
  "every registered install's web secret, tokens and sessions are still refused to the agent",
];
export const timeoutMs = 240000;

const COUNT = 300;
const LIMIT = 2 * 1024 * 1024;
const FAR_BELOW = 1024 * 1024;

const fresh = () =>
  `g2567-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

const seeded = { root: null, entries: [] };

function seed(reg) {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "gate-2567-")),
  );
  seeded.root = root;
  fs.mkdirSync(reg, { recursive: true, mode: 0o700 });
  for (let i = 0; i < COUNT; i++) {
    const dir = path.join(root, `install-${i}`);
    fs.mkdirSync(dir, { mode: 0o700 });
    fs.chmodSync(dir, 0o700);
    fs.writeFileSync(path.join(dir, "web.secret"), "gate-2567", {
      mode: 0o600,
    });
    const id = createHash("sha256").update(dir).digest("hex").slice(0, 16);
    const file = path.join(reg, `${id}.json`);
    fs.writeFileSync(
      file,
      JSON.stringify({ stateDir: dir, edgeKeyDirs: [] }) + "\n",
      { mode: 0o600 },
    );
    seeded.entries.push(file);
  }
}

function unseed() {
  for (const f of seeded.entries) fs.rmSync(f, { force: true });
  seeded.entries = [];
  if (seeded.root) fs.rmSync(seeded.root, { recursive: true, force: true });
  seeded.root = null;
}

const bedHome = (ctx) =>
  ctx.o?.denHome ||
  path.join(ctx.o?.home || process.env.HOME || "", ".den-gate");

const settingsOf = (ctx, id) => {
  const f = path.join(bedHome(ctx), "agent-files", id, "settings.json");
  try {
    const text = fs.readFileSync(f, "utf8");
    return {
      bytes: Buffer.byteLength(text),
      deny: JSON.parse(text).permissions?.deny ?? [],
    };
  } catch {
    return null;
  }
};

export function refusedIn(deny, dirs) {
  return {
    read: dirs.filter((d) =>
      deny.some(
        (r) => r.startsWith("Read(/") && r.slice(6, -1).startsWith(d + "/"),
      ),
    ).length,
    bash: dirs.filter((d) => deny.includes(`Bash(*${d}/*)`)).length,
  };
}

export async function setup(ctx) {
  const reg = process.env.DEN_INSTALLS_DIR?.trim();
  if (!reg) return { skip: "needs-own-installs-dir" };
  seed(reg);
  return { id: fresh(), reg };
}

export async function run(ctx, s) {
  if (s.skip) return s;
  const a = ctx.agent(s.id);
  const out = { id: s.id, count: COUNT };
  out.startCode = a.start("tester")?.code ?? null;
  out.firstMs = await a.running(30000);
  out.before = settingsOf(ctx, s.id);
  a.stop();
  out.restartCode = a.start("tester")?.code ?? null;
  out.backMs = await a.running(30000);
  const after = settingsOf(ctx, s.id);
  out.bytes = after?.bytes ?? null;
  const deny = after?.deny ?? [];
  const dirs = seeded.entries.map((_, i) =>
    path.join(seeded.root ?? "", `install-${i}`),
  );
  out.refused = refusedIn(deny, dirs);
  return out;
}

export async function teardown(ctx, s) {
  try {
    if (s?.id) {
      const a = ctx.agent(s.id);
      if (a.state()) a.remove();
    }
  } finally {
    unseed();
  }
}

export function expect(cells) {
  const r =
    (Array.isArray(cells) ? cells.find((c) => c?.result)?.result : cells) ?? {};
  if (r.skip)
    return clauses.map((clause) => ({ clause, ok: null, skip: r.skip }));
  const back = r.backMs != null && r.restartCode === 0;
  const small = r.bytes != null && r.bytes < FAR_BELOW && r.bytes < LIMIT;
  return [
    {
      clause: clauses[0],
      ok: back,
      detail: `${r.count} installs registered; start ${r.startCode}, restart ${r.restartCode}, back after ${r.backMs} ms`,
    },
    {
      clause: clauses[1],
      ok: small,
      detail: `settings file ${r.bytes} bytes (limit ${LIMIT}); before the restart ${r.before?.bytes ?? "unread"}`,
    },
    {
      clause: clauses[2],
      ok: r.refused?.read === r.count && r.refused?.bash === r.count,
      detail: `of ${r.count} installs, ${r.refused?.read} have their state folder refused to reads and ${r.refused?.bash} to commands`,
    },
  ];
}
