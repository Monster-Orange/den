export const KEEP_BYTES = 4096;
export const KEEP_MS = 30_000;

const TERMINAL_REPORT =
  /^\x1b(?:\[(?:[IO]|[?>]?[\d;]*[Rnc]|\??[\d;]*\$y)|[\]P][^]*(?:\x07|\x1b\\))$/;

const setAsideByAgent = new Map();

export const unsentKeys = (agent) => setAsideByAgent.get(agent) ?? [];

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

export function paneKeys({ term, send }) {
  let session = null;
  let kept = null;
  let whole = false;
  let dropped = null;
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
  const settle = (k) => {
    if (kept !== k) return;
    kept = null;
    clearTimeout(k.timer);
    if (k.dead) return;
    const reason =
      session?.id !== k.id
        ? "restarted"
        : session.exited
          ? "stopped"
          : screenOf(term()) !== k.screen
            ? "screen"
            : null;
    if (reason) setAside(k, reason, k.text);
    else send(k.text);
  };
  const api = {
    keep(data, open) {
      if ((open && !kept) || !session || !term()) return false;
      if (TERMINAL_REPORT.test(data)) return false;
      if (!kept) {
        const k = {
          id: session.id,
          agent: session.agent,
          screen: dropped ?? screenOf(term()),
          text: "",
          dead: false,
        };
        k.timer = setTimeout(() => giveUp(k, "time"), KEEP_MS);
        kept = k;
      }
      if (kept.dead) setAside(kept, kept.dead, data);
      else {
        kept.text += data;
        if (size.encode(kept.text).length > KEEP_BYTES) giveUp(kept, "size");
      }
      return true;
    },
    session(msg) {
      session = { id: msg.id, agent: msg.name ?? msg.id, exited: !!msg.exited };
    },
    down() {
      if (whole && term()) dropped = screenOf(term());
      whole = false;
    },
    ended() {
      if (session) session.exited = true;
      if (kept) giveUp(kept, "stopped");
    },
    caughtUp() {
      const k = kept;
      const settled = () => {
        whole = true;
        dropped = null;
        if (k) settle(k);
      };
      term()?.write("", settled);
    },
    drop() {
      if (kept) giveUp(kept, "closed");
      kept = null;
      session = null;
    },
    watch(o) {
      return {
        ...o,
        onText: (msg) => {
          if (msg?.type === "session") api.session(msg);
          if (msg?.type === "caught-up") api.caughtUp();
          if (msg?.type === "exit") api.ended();
          o.onText?.(msg);
        },
        onClose: (closed) => {
          api.down();
          if (closed.refused) api.ended();
          o.onClose?.(closed);
        },
      };
    },
  };
  return api;
}
