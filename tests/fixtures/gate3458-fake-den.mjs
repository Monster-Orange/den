import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export function fakeDen(fault = null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate3458-"));
  const transcript = path.join(dir, "t.jsonl");
  const log = [{ k: "start", v: { filesDir: dir } }];
  const outbox = [];
  const watched = [];
  let screen = "";
  let keys = [];
  let slashed = false;
  let drafted = false;
  let state = null;
  const rec = (o) => fs.appendFileSync(transcript, `${JSON.stringify(o)}\n`);
  const held = () =>
    (fault === "words-hold" && screen.includes("run the tests")) ||
    (fault === "faint-counts" && drafted && screen.includes("\x1b[2m")) ||
    (fault === "slash-reads-busy" && slashed);
  const step = () => {
    for (const file of watched) {
      if (!fs.existsSync(file)) continue;
      const name = path.basename(file);
      let row = outbox.find((m) => m.text === name);
      if (row?.state === "delivered") continue;
      if (!row) outbox.push((row = { id: name, text: name, state: "waiting" }));
      if (held()) continue;
      Object.assign(row, { state: "delivered", route: "socket" });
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
      log.push({ k: "input", v: text });
    },
    mcp: (_tool, args) => watched.push(args.file),
    shq: (cmd) => {
      slashed = true;
      fs.writeFileSync(/printf x > '([^']+)'/.exec(cmd)[1], "x");
    },
    typed: () => keys,
  };
  const found = {
    waitFor: async () => undefined,
    click: async () => undefined,
  };
  const ctx = {
    now: () => Date.now(),
    sleep: async () => step(),
    until: async (pred) => (step(), pred() ? 1 : null),
    agent: () => agent,
    stub: { socket: () => undefined },
    stubLog: (_id, o) => log.filter((x) => x.k === o.k),
    readBed: () => JSON.stringify({ "gate-3458-idle": outbox }),
    transcriptPath: () => transcript,
    goto: async () => undefined,
    page: {
      locator: () => ({ first: () => found }),
      keyboard: {
        type: async (text) => {
          drafted = true;
          keys = [{ text }];
        },
        press: async () => undefined,
      },
    },
  };
  return {
    ctx,
    close: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}
