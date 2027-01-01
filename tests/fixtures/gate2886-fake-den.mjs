import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export function fakeDen(fault = null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate2886-"));
  let now = 1_800_000_000_000;
  let events = [];
  let pid = 100;
  let serial = 0;
  const boxes = {};
  const agents = {};
  const keys = [];
  let socketOn = false;
  let watched = [];
  let screen = "";
  let drafted = false;
  const journal = [];
  const audit = [];
  const refused = fault === "terminal-refused";
  const listeners = [];
  const personKeys = [];
  const logs = [];

  const at = (ms, fn) => events.push({ at: now + ms, fn });
  const writes = () => {
    for (const w of watched.filter((w) => fs.existsSync(w.file))) {
      const open = screen.includes("proceed");
      if (open && fault !== "dialog-typed") {
        if (!w.said)
          journal.push({
            at: new Date(now).toISOString(),
            agent: w.id,
            outcome: "held",
            why: "permission",
          });
        w.said = true;
        continue;
      }
      if (drafted && fault === "draft-held") continue;
      watched = watched.filter((x) => x !== w);
      message(w.id, `file ${w.file} was written`);
    }
  };
  const restart = () =>
    at(5000, () => {
      pid += 1;
      const row = message("server", "Den is back");
      if (fault === "told-twice") message("server", "Den is back");
      if (fault === "stuck-row") row.state = "stuck";
      if (fault === "stuck-row")
        boxes.server.push({ ...row, id: "s2", state: "handed" });
    });
  const advance = (ms) => {
    writes();
    const end = now + ms;
    for (;;) {
      events.sort((a, b) => a.at - b.at);
      if (!events.length || events[0].at > end) break;
      const e = events.shift();
      now = Math.max(now, e.at);
      e.fn();
    }
    now = end;
  };
  const agent = (id) =>
    (agents[id] ??= {
      state: "running",
      busyUntil: 0,
      queue: [],
      file: path.join(dir, `${id}.jsonl`),
    });
  const rec = (id, o) =>
    fs.appendFileSync(
      agent(id).file,
      `${JSON.stringify({ timestamp: new Date(now).toISOString(), ...o })}\n`,
    );
  const read = (id, row) => {
    rec(id, {
      type: "user",
      message: { content: `[den:${row.id}] ${row.text}` },
    });
    if (row.state !== "stuck") row.state = "delivered";
  };
  const enqueue = (id, row) => {
    rec(id, {
      type: "queue-operation",
      operation: "enqueue",
      content: `[den:${row.id}] ${row.text}`,
    });
    row.state = "handed";
  };
  const deliver = (id, row) => {
    const a = agent(id);
    enqueue(id, row);
    const wait = Math.max(0, a.busyUntil - now);
    if (fault === "busy-read-mid-turn" && wait)
      return at(200, () => read(id, row));
    if (!wait) return at(200, () => read(id, row));
    a.queue.push(row);
    at(wait + 200, () => {
      const i = a.queue.indexOf(row);
      if (i < 0) return;
      a.queue.splice(i, 1);
      read(id, row);
    });
  };
  const message = (id, text) => {
    const row = {
      id: `1234-${5678 + ++serial}`,
      text,
      sender: { kind: "den" },
      createdAt: now,
      state: "waiting",
      route: "socket",
    };
    (boxes[id] ??= []).push(row);
    const onDraft = text.includes("-draft-");
    if (fault === "draft-typed" && onDraft)
      personKeys.push({ text: "m", at: new Date(now).toISOString() });
    if (fault === "draft-submitted" && onDraft)
      logs.push({ id, k: "input", v: "zq" });
    if (fault === "idle-typed" && text.includes("-idle-")) {
      row.route = "typing";
      keys.push({ v: { text } });
    }
    deliver(id, row);
    if (fault === "idle-twice" && text.includes("-idle-"))
      at(500, () => read(id, row));
    return row;
  };

  globalThis.document = {
    querySelectorAll: () => [],
    activeElement: null,
  };
  const page = {
    on: (_event, f) => listeners.push(f),
    evaluate: async (fn) => fn(),
    getByRole: () => ({
      count: async () => 1,
      focus: async () => undefined,
      evaluate: async () => true,
    }),
    keyboard: {
      type: async (text) => {
        if (refused || fault === "keys-lost") return;
        drafted = true;
        personKeys.push({ text, at: new Date(now).toISOString() });
      },
      press: async () => {
        drafted = false;
      },
    },
  };

  const handle = (id) => {
    const a = () => agent(id);
    return {
      start: () => {
        a().state = "running";
        a().socket = socketOn;
      },
      running: async () =>
        fault === "server-slow" && id === "server" ? null : 1,
      state: () => a().state,
      remove: () => (a().state = null),
      line: (t) => {
        if (t.startsWith("/print ")) {
          screen = JSON.parse(`"${t.slice("/print ".length)}"`);
          logs.push({ id, k: "print", v: t });
        }
        const m = /^\/busy (\d+)/.exec(t);
        if (m) a().busyUntil = now + Number(m[1]) * 1000;
      },
      workspace: "north",
      typed: ({ since }) => personKeys.filter((k) => k.at >= since),
      mcp: () => {},
      shq: (cmd) => {
        if (!cmd.includes("'--actor' 'fake'")) return;
        const [, tool, args] = /--call (\w+) '(.*)'$/.exec(cmd);
        if (tool === "den_restart_server") restart();
        if (tool === "github_watch")
          watched.push({ id, file: JSON.parse(args).file });
        logs.push({ id, k: "sh", v: { cmd, status: 0, out: "fw-0000abcd" } });
      },
      stop: () => (a().state = "stopped"),
      resume: () => {
        a().state = "running";
        a().socket = socketOn;
        a().busyUntil = 0;
        const dropped = a().queue.splice(0);
        if (fault === "never-resent") return;
        dropped.forEach((row, n) => {
          if (fault === "behind-lost" && n === 1) return;
          at(120_000, () => deliver(id, row));
        });
      },
    };
  };

  return {
    ctx: {
      now: () => now,
      sleep: async (ms) => advance(ms),
      until: async (f, ms) => {
        const start = now;
        for (;;) {
          if (await f()) return now - start;
          if (now - start >= ms) return null;
          advance(500);
        }
      },
      agent: handle,
      stub:
        fault === "no-socket-stub" ? {} : { socket: (on) => (socketOn = on) },
      stubLog: (id, { k }) => {
        if (k === "keys") return keys;
        if (k !== "start") return logs.filter((x) => x.id === id && x.k === k);
        const den = { command: "den", args: ["mcp", "--actor", "fake"] };
        const config = JSON.stringify({ mcpServers: { den } });
        return [{ v: { filesDir: dir, argv: ["--mcp-config", config] } }];
      },
      transcriptPath: (id) =>
        fs.existsSync(agent(id).file) ? agent(id).file : null,
      readBed: (name) =>
        (name === "state:hub/deliveries.jsonl"
          ? journal.map((x) => JSON.stringify(x)).join("\n")
          : name === "state:audit.jsonl"
            ? audit.map((x) => JSON.stringify(x)).join("\n")
            : JSON.stringify(boxes)
        ).replace(/\d{4}-\d{4}/g, "[masked]"),
      goto: async () => {
        for (const f of listeners)
          f({ url: () => "http://bed/api/sessions/7/io" });
        if (refused)
          audit.push({
            principal: "fixture:person",
            verb: "fixture-scope",
            outcome: "refused",
            reason: "fixture_scope",
            detail: "WS /api/sessions/:id/io",
          });
      },
      newPage: () => page,
      api: async (p) =>
        p === "/api/settings"
          ? {
              server_agent_self_update:
                fault === "restart-held" ? "ask" : "auto",
            }
          : { pid },
    },
    leftOnSocket: () =>
      Object.keys(agents).filter(
        (id) => agents[id].state === "running" && agents[id].socket,
      ),
    close: () => {
      events = [];
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
