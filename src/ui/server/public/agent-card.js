import { t } from "/agents-core.js";
import { keysReady, refit } from "/agents-term.js";
import { cardLines } from "/card-lines.js";
import { termKeySeq } from "/term-input.js";
import { isStopped } from "/agents-rows.js";
import { showTerminal } from "/agent-read.js";

const KEYS = ["1", "2", "3", "up", "down", "esc", "enter"];
const FACE = { up: "↑", down: "↓" };
const KINDS = {
  approval: "held",
  permission: "terminal",
  asked: "question",
};

const node = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

function button(cls, key, label, onTap) {
  const b = node("button", `den-btn ${cls}`, label);
  b.type = "button";
  b.dataset.agcard = key;
  b.addEventListener("click", () => onTap(b));
  return b;
}

function insert(p, el) {
  p.el.insertBefore(el, p.composer?.el ?? p.el.querySelector(".agto") ?? null);
  refit(p);
}

function drop(p) {
  const card = p.card;
  if (!card) return;
  card.el?.remove();
  card.keys?.remove();
  p.card = null;
  refit(p);
}

function shell(p, kind, sig) {
  drop(p);
  const el = node("section", "agcard");
  el.dataset.agcard = "card";
  el.dataset.kind = kind;
  el.setAttribute("aria-label", t("ag.card.label"));
  p.card = { el, kind, sig, keys: null };
  return el;
}

function keyRow(p) {
  const row = node("div", "agcard-keys");
  row.dataset.agcard = "keys";
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", t("ag.keys.show"));
  const face = { esc: t("ag.keys.escKey"), enter: t("ag.keys.enterKey") };
  for (const k of KEYS) {
    const b = node("button", "den-btn", face[k] ?? FACE[k] ?? k);
    b.type = "button";
    b.dataset.key = k;
    if (k === "up" || k === "down" || k === "esc" || k === "enter")
      b.setAttribute("aria-label", t(`ag.keys.${k}`));
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", () => {
      const seq = /^\d$/.test(k)
        ? k
        : termKeySeq(k, !!p.term?.modes?.applicationCursorKeysMode);
      p.inputAt = performance.now();
      p.typeIn?.(seq);
    });
    b.disabled = true;
    row.append(b);
  }
  p.cardKeys = () => {
    if (keysReady(p)) for (const b of row.children) b.disabled = false;
  };
  p.cardKeys();
  return row;
}

function answerInTerminal(p) {
  const card = p.card;
  card.el.dataset.answering = "";
  if (p.read) showTerminal(p, true);
  if (!card.keys) {
    card.keys = keyRow(p);
    insert(p, card.keys);
  }
}

function paintAsk(r, p, kind) {
  const what = r.attnWhat ?? "";
  const sig = `${kind}:${what}`;
  if (p.card?.sig === sig) return;
  const el = shell(p, kind, sig);
  if (kind === "terminal") {
    el.dataset.tool = what;
    el.append(
      node("b", "agcard-title", t("ag.card.wants", { tool: what })),
      node("p", "agcard-note", t("ag.card.whole")),
    );
  } else {
    if (what) el.append(node("b", "agcard-title", what));
    el.append(node("p", "agcard-note", t("ag.card.choices")));
  }
  el.append(
    button("primary", "answer", t("ag.card.answer"), () => answerInTerminal(p)),
  );
  insert(p, el);
}

function detailLines(w) {
  if (!window.denApDetailLines) return [];
  return cardLines(w, window.denApDetailLines).map((parts) => {
    const line = node("div", "agcard-detail");
    for (const x of parts) {
      if (typeof x === "string") line.append(x);
      else {
        const a = node("a", "", x.text);
        a.href = x.href;
        line.append(a);
      }
    }
    return line;
  });
}

async function decide(p, id, decision, b) {
  const run = (headers) =>
    window.denShell.api(
      "POST",
      `/api/approvals/${encodeURIComponent(id)}/decide`,
      { decision },
      { headers },
    );
  const done = await window.denShell.busyAction(`decide-${decision}`, run, {
    button: b,
    toastFast: false,
  });
  if (!done) return;
  if (decision === "allow" && done.result?.ok === false)
    window.denShell.toast?.(
      t("ag.card.failed", { error: done.result.error || "?" }),
    );
  drop(p);
}

async function paintHeld(r, p) {
  if (p.asking) return;
  p.asking = true;
  const out = await window.denShell
    .api("GET", "/api/approvals", undefined, { quiet: true })
    .catch(() => null);
  p.asking = false;
  if (p.closed || p.waitingWhy !== "approval") return;
  const w = out?.pending?.find((x) => x.agent === r.agent);
  if (!w) return drop(p);
  if (p.card?.sig === w.id) return;
  const el = shell(p, "held", w.id);
  el.dataset.ap = w.id;
  el.append(node("b", "agcard-title", w.summary));
  if (w.note) el.append(node("p", "agcard-note", `“${w.note}”`));
  el.append(...detailLines(w));
  const acts = node("div", "agcard-acts");
  acts.append(
    button("", "deny", t("ap.deny"), (b) => decide(p, w.id, "deny", b)),
    button("primary", "allow", t("ap.allow"), (b) =>
      decide(p, w.id, "allow", b),
    ),
  );
  el.append(
    acts,
    button("agcard-more", "more", t("ag.card.more"), () =>
      window.denShell.openApproval(w.id),
    ),
  );
  insert(p, el);
}

function paintStopped(p, resume) {
  if (p.card?.kind === "stopped") return;
  const el = shell(p, "stopped", "stopped");
  el.append(
    node("p", "agcard-note", t("ag.card.stopped")),
    button("", "resume", t("ag.resume"), resume),
  );
  insert(p, el);
}

export function paintCard(r, p, resume) {
  if (isStopped(r)) return paintStopped(p, (b) => resume(r, b));
  p.waitingWhy = r.waiting ? r.waitingWhy : "";
  const kind = KINDS[p.waitingWhy];
  if (!kind) return drop(p);
  if (kind === "held") return void paintHeld(r, p);
  paintAsk(r, p, kind);
}

const CSS = `
.agcard,.agcard-keys{display:none}
@media (pointer:coarse) and (max-width:480px){
.pane .agcard{display:block;margin:0;padding:10px 12px;max-height:35vh;overflow-y:auto;background:var(--raised);border-top:1px solid var(--border);border-left:4px solid var(--warn);overflow-wrap:anywhere}
.pane .agcard[data-kind="stopped"]{display:flex;align-items:center;gap:8px;padding:8px 12px;border-left:0;background:var(--surface)}
.pane .agcard[data-kind="stopped"] .agcard-note{flex:1;margin:0}
.pane:not([data-reading]) .agcard[data-answering]{display:none}
.agcard-title{display:block}
.agcard-note,.agcard-detail{margin:4px 0;font-size:14px;color:var(--muted)}
.agcard-acts{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:8px}
.pane .agcard .agcard-acts .den-btn{min-height:52px;font-size:17px;justify-content:center}
.pane .agcard [data-agcard="deny"]{border-color:var(--bad);color:var(--bad)}
.pane .agcard [data-agcard="more"]{display:block;margin:4px auto 0;border:0;background:none;color:var(--accent-text);text-decoration:underline;font-size:14px}
.pane .agcard .den-btn{min-height:44px;min-width:44px}
.pane .agcard [data-agcard="answer"]{width:100%;margin-top:8px}
.pane:not([data-reading]) .agcard-keys{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:3px;padding:4px 8px 0}
.pane .agcard-keys > button{min-height:44px;min-width:0;padding:0}
}
`;

document.head.append(node("style", "", CSS));
