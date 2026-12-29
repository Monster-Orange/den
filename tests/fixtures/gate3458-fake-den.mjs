import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export function fakeDen(fault = null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate3458-"));
  const transcript = path.join(dir, "t.jsonl");
  let clock = 1_800_000_000_000;
  const log = [];
  const note = (k, v) => log.push({ t: new Date(clock).toISOString(), k, v });
  note("start", { filesDir: dir });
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
      if (!fs.existsSync(p.file)) watched.push(p.file);
      note("sh", {
        cmd: "mcp --call github_watch",
        status: 0,
        out: '{"ok":true,"watch":{"id":"fw-0a1b2c3d"}}',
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
      Object.assign(row, { state: "delivered", route: "socket" });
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
    mcp: (_tool, args) => {
      if (fault === "no-watch" && !asked++) return;
      rec({ type: "user", message: { content: `/shq ${args.file}` } });
      pending.push({ file: args.file, wait: fault === "late-watch" ? 2 : 0 });
    },
    shq: (cmd) => {
      slashed = true;
      fs.writeFileSync(/printf x > '([^']+)'/.exec(cmd)[1], "x");
    },
    typed: () => keys,
  };
  const found = {
    waitFor: async () => undefined,
    focus: async () => undefined,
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
    readBed: () =>
      JSON.stringify({ "gate-3458-idle": outbox }).replace(
        /\b[A-Z0-9]{3,4}-[A-Z0-9]{3,4}\b/g,
        "XXXX-XXXX",
      ),
    transcriptPath: () => transcript,
    goto: async () => undefined,
    page: null,
    newPage: () => ({
      getByRole: () => found,
      keyboard: {
        type: async (text) => {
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
