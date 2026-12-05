export const PTY = "1.2.0-beta.18";
export const INTEGRITY =
  "sha512-ryy4liRcw6QBBKWDIbJgTW7Pw8NI2xjri/5s/LZg/jJ8ZVg8MgA1xI/vjpT5qTvDvPjUpU5NybJBrKRgK/QvlA==";

export function fakeBed({ broken = null, cap = 8, capIn = "den.yml" } = {}) {
  let host = 3;
  let machine = 40;
  let next = 0;
  const open = new Set();
  const json = (status, body) => ({ status, body: JSON.stringify(body) });
  const ctx = {
    async fetch(p, init = {}) {
      const method = init.method ?? "GET";
      if (p === "/api/sessions" && method === "GET")
        return json(200, { sessions: [], workspaces: ["north"] });
      if (/^\/api\/(workspaces\/[^/]+\/)?sessions/.test(p) && method !== "GET")
        return json(403, {
          ok: false,
          code: "fixture_scope",
          error:
            "The fixture person can only use the pages and the few writes live checks need: not this.",
        });
      return json(404, { ok: false });
    },
    cli(args) {
      if (args[0] === "sessions" && args[1] === "start") {
        const at = (f) => args[args.indexOf(f) + 1];
        if (at("--workspace") !== "north" || !args.includes("--"))
          return { code: 2, out: "", err: "✗ usage" };
        if (broken === "nostart")
          return { code: 1, out: "", err: "✗ the session host is not running" };
        if (open.size >= cap)
          return {
            code: 1,
            out: "",
            err:
              broken === "reason"
                ? "✗ cap"
                : `✗ ${cap} sessions are running (sessions.max_concurrent is ${cap})\n  Stop one first (\`den sessions kill <name>\`), or raise sessions.max_concurrent.`,
          };
        const name = at("--name");
        open.add(name);
        next++;
        host++;
        machine++;
        return {
          code: 0,
          out: args.includes("--json")
            ? JSON.stringify({
                session: {
                  name,
                  pid: 1000 + next,
                  ref: { id: `s${next}` },
                  startedAt: new Date(0).toISOString(),
                },
                dropped: [],
              })
            : `started ${name} (id s${next}, pid ${1000 + next})\n  attach: den sessions attach ${name}`,
          err: "",
        };
      }
      if (args[0] === "sessions" && args[1] === "kill") {
        if (open.delete(args[2]) && broken !== "leak") {
          host--;
          machine--;
        }
        if (broken === "others" && open.size === 0) machine += 3;
        return { code: 0, out: `stopped ${args[2]}`, err: "" };
      }
      if (args[0] !== "doctor") return { code: 2, out: "", err: "" };
      const checks =
        broken === "doctor"
          ? [{ id: "node", status: "ok", detail: "v24" }]
          : [
              {
                id: "terminal_host_ptys",
                status: "ok",
                detail: `the terminal host holds ${host} PTYs (✗ above 400, sessions.pty_warn_above); the machine uses ${machine} of 511`,
                code: "ok",
                ptys: {
                  host,
                  warnAbove: 400,
                  machineUsed: machine,
                  machineMax: 511,
                },
              },
            ];
      return { code: 0, out: JSON.stringify({ ok: true, checks }), err: "" };
    },
    readBed(rel) {
      if (rel === "node_modules/@lydell/node-pty/package.json")
        return JSON.stringify({
          name: "@lydell/node-pty",
          version: broken === "pty" ? "1.2.0-beta.17" : PTY,
        });
      if (rel === "package-lock.json")
        return JSON.stringify({
          packages: {
            "node_modules/@lydell/node-pty": {
              version: broken === "pty" ? "1.2.0-beta.17" : PTY,
              integrity: broken === "pty" ? "sha512-other" : INTEGRITY,
            },
          },
        });
      if (rel === "den.yml")
        return capIn === "den.yml"
          ? `name: bed\nsessions:\n  close_grace_seconds: 5\n  max_concurrent: ${cap}\nagents:\n  max_concurrent: 4\n`
          : "name: bed\nagents:\n  max_concurrent: 4\n";
      if (rel === "node_modules/@monster-orange/den/src/shared/den-config.ts")
        return (
          (broken === "keys"
            ? 'const KEYS = ["close_grace_seconds"];'
            : 'const KEYS = ["close_grace_seconds", "pty_close_seconds", "pty_warn_above", "pty_machine_warn_percent"];') +
          `\nexport const DEFAULT_SESSIONS_MAX_CONCURRENT = ${capIn === "default" ? cap : 8};`
        );
      return null;
    },
    async until(fn, _ms) {
      for (let i = 0; i < 3; i++) if (await fn()) return 0;
      return null;
    },
    notes: [],
    log(...a) {
      this.notes.push(a.join(" "));
    },
    async sleep() {},
    openNow: () => open.size,
  };
  return { ctx };
}
