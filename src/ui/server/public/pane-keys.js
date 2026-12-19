export const KEEP_BYTES = 4096;
export const KEEP_MS = 30_000;
export const UNSENT_MAX = 5;

const TERMINAL_REPORT =
  /^\x1b(?:\[(?:[IO]|[?>]?[\d;]*[Rnc]|\??[\d;]*\$y)|[\]P][^]*(?:\x07|\x1b\\))$/;

const setAsideByAgent = new Map();

export const unsentKeys = (agent) => setAsideByAgent.get(agent) ?? [];

const PASTE = /\x1b\[200~([^\x1b]*)\x1b\[201~/g;
const TEXT_THEN_AT_MOST_ONE_ENTER = /^[^\x00-\x1f\x7f-\x9f]*\r?$/;

const onlyText = (typed) =>
  TEXT_THEN_AT_MOST_ONE_ENTER.test(typed.replace(PASTE, "$1"));

export function screenOf(term) {
  const b = term.buffer.active;
  const rows = [b.type, term.cols, term.rows, b.cursorX, b.cursorY];
  for (let y = 0; y < term.rows; y++) {
    const line = b.getLine(b.baseY + y);
    let row = "";
    for (let x = 0; line && x < term.cols; x++) {
      const c = line.getCell(x);
      row +=
        `${c.getChars()},${c.getFgColorMode()}:${c.getFgColor()},` +
        `${c.getBgColorMode()}:${c.getBgColor()},` +
        `${c.isInverse()}${c.isBold()}${c.isDim()}${c.isUnderline()};`;
    }
    rows.push(row);
  }
  return rows.join("\n");
}

const size = new TextEncoder();
const fitting = (text) => {
  let out = text.slice(0, KEEP_BYTES);
  while (size.encode(out).length > KEEP_BYTES) out = out.slice(0, -1);
  return out;
};
const setAside = (k, reason, text) => {
  const list = setAsideByAgent.get(k.agent) ?? [];
  let entry = list.find((e) => e.of === k);
  if (!entry) {
    entry = { of: k, session: k.id, reason, text: "" };
    list.push(entry);
    if (list.length > UNSENT_MAX) list.shift();
    setAsideByAgent.set(k.agent, list);
  }
  entry.text = fitting(entry.text + text);
};
const giveUp = (k, reason) => {
  if (k.dead) return;
  k.dead = reason;
  setAside(k, reason, k.text);
  k.text = "";
  clearTimeout(k.timer);
};

export function paneKeys({ term, send }) {
  let session = null;
  let kept = null;
  let whole = false;
  let dropped = null;
  let droppedId = null;
  let replaying = false;
  let unsure = null;
  const settle = (k, prompt) => {
    if (kept !== k) return;
    kept = null;
    clearTimeout(k.timer);
    if (k.dead) return;
    const reason =
      session?.id !== k.id
        ? "restarted"
        : session.exited
          ? "stopped"
          : Date.now() - k.at >= KEEP_MS
            ? "time"
            : k.live && screenOf(term()) === k.screen
              ? null
              : screenOf(term()) !== k.before
                ? "screen"
                : !prompt
                  ? "question"
                  : !onlyText(k.text)
                    ? "keys"
                    : null;
    if (reason) setAside(k, reason, k.text);
    else if (send(k.text)) unsure = k;
    else setAside(k, "unknown", k.text);
  };
  const api = {
    keep(data, open) {
      if (!session || !term()) return false;
      if (open && !kept && !(replaying && session.claude)) return false;
      if (TERMINAL_REPORT.test(data)) return false;
      if (!kept) {
        const k = {
          id: dropped === null ? session.id : droppedId,
          agent: session.agent,
          live: open,
          screen: screenOf(term()),
          before: dropped ?? screenOf(term()),
          at: Date.now(),
          text: "",
          dead: false,
        };
        if (!open && replaying && k.screen !== k.before) k.dead = "screen";
        k.timer = setTimeout(() => giveUp(k, "time"), KEEP_MS);
        kept = k;
      }
      if (!open) kept.live = false;
      if (kept.dead) setAside(kept, kept.dead, data);
      else {
        kept.text += data;
        if (size.encode(kept.text).length > KEEP_BYTES) giveUp(kept, "size");
      }
      return true;
    },
    session(msg) {
      session = {
        id: msg.id,
        agent: msg.name ?? msg.id,
        claude: !!msg.claude,
        exited: !!msg.exited,
      };
    },
    down() {
      if (whole && term()) {
        dropped = screenOf(term());
        droppedId = session?.id;
      }
      whole = false;
      if (kept) kept.live = false;
      if (unsure) setAside(unsure, "unknown", unsure.text);
      unsure = null;
    },
    opened() {
      replaying = dropped !== null;
    },
    synced() {
      unsure = null;
    },
    ended() {
      if (session) session.exited = true;
      if (kept) giveUp(kept, "stopped");
    },
    caughtUp(prompt) {
      const settled = () => {
        whole = true;
        replaying = false;
        dropped = null;
        if (kept) settle(kept, prompt);
      };
      term()?.write("", settled);
    },
    drop() {
      if (kept) giveUp(kept, "closed");
      kept = null;
      session = null;
    },
    watch: (o) => watching(api, o),
  };
  return api;
}

function watching(api, o) {
  return {
    ...o,
    onText: (msg) => {
      if (msg?.type === "session") api.session(msg);
      if (msg?.type === "caught-up") api.caughtUp(msg.prompt === true);
      if (msg?.type === "synced") api.synced();
      if (msg?.type === "exit") api.ended();
      o.onText?.(msg);
    },
    onOpen: (sock, again) => {
      api.opened();
      o.onOpen?.(sock, again);
    },
    onClose: (closed) => {
      api.down();
      if (closed.refused) api.ended();
      o.onClose?.(closed);
    },
  };
}
