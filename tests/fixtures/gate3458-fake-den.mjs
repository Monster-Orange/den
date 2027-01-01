import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const REFUSED = {
  actor: "user",
  principal: "fixture:person",
  verb: "fixture-scope",
  detail: "WS /api/sessions/16f0d015/io",
  outcome: "refused",
  reason: "fixture_scope",
};
const TRIMMED = ["audit-trimmed", "audit-trimmed-unrefused"];
const NO_KEYS = [
  "keys-dropped",
  "terminal-refused",
  "other-refusal",
  "refused-before",
  "other-agent-refused",
  ...TRIMMED,
];

export function fakeDen(fault = null) {
  const sockets = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate3458-"));
  const transcript = path.join(dir, "t.jsonl");
  let clock = 1_800_000_000_000;
  const audited = (row) => ({ ts: new Date(clock).toISOString(), ...row });
  const audit = fault === "refused-before" ? [audited(REFUSED)] : [];
  if (TRIMMED.includes(fault)) {
    for (let i = 0; i < 399; i++)
      audit.push(audited({ ...REFUSED, detail: "/api/web/waiting" }));
    audit.push(audited(REFUSED));
  }
  const log = [];
  const note = (k, v) => log.push({ t: new Date(clock).toISOString(), k, v });
  const config = path.join(dir, "mcp.json");
  fs.writeFileSync(
    config,
    JSON.stringify({
      mcpServers: {
        den: {
          command: "/opt/den/bin/den",
          args: ["mcp", "--workspace", "north", "--actor", "agent:stub"],
          env: { DEN_HOME: "/tmp/den's home" },
        },
      },
    }),
  );
  if (fault === "socket-silent") note("socket", "listening");
  note("start", { argv: ["--mcp-config", config], filesDir: dir });
  let dialogs = ["cl-overlay"];
  let focused = "BODY";
  let dropped = 0;
  globalThis.document = {
    querySelectorAll: () =>
      dialogs.map((id) => ({ id, close: () => (dialogs = []) })),
    get activeElement() {
      return { getAttribute: () => focused, tagName: "BODY" };
    },
  };
  const outbox = [];
  const pending = [];
  const watched = [];
  let screen = "";
  let keys = [];
  let slashed = false;
  let asked = 0;
  let drafted = false;
  let state = null;
  const rec = (o) => fs.appendFileSync(transcript, `${JSON.stringify(o)}\n`);
  const held = () =>
    (fault === "words-hold" && screen.includes("run the tests")) ||
    (fault === "faint-counts" && drafted && screen.includes("\x1b[2m")) ||
    (fault === "slash-reads-busy" && slashed);
  const register = () => {
    for (const p of [...pending]) {
      if (p.wait-- > 0) continue;
      pending.splice(pending.indexOf(p), 1);
      if (p.actor && !fs.existsSync(p.file)) watched.push(p.file);
      note("sh", {
        cmd: p.cmd,
        status: p.actor ? 0 : 1,
        out: p.actor ? '{"ok":true,"watch":{"id":"fw-0a1b2c3d"}}' : "",
      });
    }
  };
  const step = (ms = 1000) => {
    clock += ms;
    register();
    for (const file of watched) {
      if (!fs.existsSync(file)) continue;
      const name = path.basename(file);
      let row = outbox.find((m) => m.text === name);
      if (row?.state === "delivered") continue;
      if (!row) {
        const pair = fault === "masked-id" ? "0234-4900" : "ab12-cd34";
        const id = `9f1c2d3e-${pair}-abcd-00000000000${outbox.length}`;
        outbox.push((row = { id, text: name, state: "waiting" }));
      }
      if (held()) continue;
      Object.assign(row, {
        state: "delivered",
        route: fault === "socket-silent" ? "typing" : "socket",
      });
      rec({ type: "user", message: { content: `[den:${row.id}] ${name}` } });
      if (fault === "twice")
        rec({ type: "user", message: { content: `[den:${row.id}] ${name}` } });
    }
  };
  const agent = {
    workspace: "north",
    state: () => state,
    start: () => {
      state = "running";
      rec({ type: "assistant", message: { content: [] } });
    },
    running: async () => 1,
    remove: () => (state = null),
    line: (text) => {
      screen = JSON.parse(`"${text.slice("/print ".length)}"`);
      note("input", text);
      note("print", text);
    },
    mcp: () =>
      note("sh", {
        cmd: "mcp --call github_watch",
        status: 1,
        err: "this MCP server isn't an agent's",
      }),
    shq: (cmd) => {
      rec({ type: "user", message: { content: `/shq ${cmd}` } });
      if (!cmd.includes("--call github_watch")) {
        slashed = true;
        fs.writeFileSync(/printf x > '([^']+)'/.exec(cmd)[1], "x");
        return;
      }
      if (fault === "no-watch" && !asked++) return;
      const file = JSON.parse(
        /--call github_watch '([^']+)'/.exec(cmd)[1],
      ).file;
      pending.push({
        file,
        cmd: cmd.slice(0, 300),
        actor: cmd.includes("'--actor' 'agent:"),
        wait: fault === "late-watch" ? 2 : 0,
      });
    },
    typed: () => keys,
  };
  const found = {
    count: async () => 1,
    evaluate: async () => focused === "Terminal input",
    focus: async () => {
      if (!dialogs.length) focused = "Terminal input";
    },
  };
  const ctx = {
    now: () => clock,
    sleep: async (ms) => step(ms),
    until: async (pred) => {
      for (let i = 0; i < 8; i++) {
        step();
        if (await pred()) return 1;
      }
      return null;
    },
    agent: () => agent,
    stub: { socket: () => undefined },
    stubLog: (_id, o) =>
      log.filter((x) => x.k === o.k && (!o.since || x.t >= o.since)),
    readBed: (name) =>
      name === "state:audit.jsonl"
        ? audit.map((x) => JSON.stringify(x)).join("\n")
        : JSON.stringify({ "gate-3458-idle": outbox }).replace(
            /\b[A-Z0-9]{3,4}-[A-Z0-9]{3,4}\b/g,
            "XXXX-XXXX",
          ),
    transcriptPath: () => transcript,
    goto: async (_page, to) => {
      if (!to.startsWith("/agents?")) return;
      for (const heard of sockets)
        heard({
          url: () => "ws://127.0.0.1:4000/api/sessions/16f0d015/io",
          isClosed: () => true,
        });
      if (TRIMMED.includes(fault)) audit.splice(0, 200);
      if (fault === "terminal-refused" || fault === "audit-trimmed")
        audit.push(audited(REFUSED));
      if (fault === "other-agent-refused")
        audit.push(
          audited({ ...REFUSED, detail: "WS /api/sessions/aa11bb22/io" }),
        );
      if (fault === "other-refusal")
        audit.push(audited({ ...REFUSED, detail: "/api/settings" }));
    },
    page: null,
    newPage: () => ({
      on: (event, heard) => {
        if (event === "websocket") sockets.push(heard);
      },
      evaluate: async (fn) => fn(),
      getByRole: () => found,
      keyboard: {
        type: async (text) => {
          if (dialogs.length || NO_KEYS.includes(fault)) return;
          if (fault === "slow-socket" && !dropped++) return;
          drafted = true;
          keys = [{ text }];
        },
        press: async () => undefined,
      },
    }),
  };
  return {
    ctx,
    close: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}
