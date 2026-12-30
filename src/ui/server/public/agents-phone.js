import { esc, rowOf, st, t } from "/agents-core.js";
import { TERM_KEYS, termKeySeq } from "/term-input.js";
import { TWO_SCREENS, twoScreens, watchKeyboard } from "/phone-screen.js";
import { refit } from "/agents-term.js";
import { paintPhoneBar } from "/phone-bar.js";
import { paintReading } from "/agent-read.js";
import { paintCard } from "/agent-card.js";
import { PAGE } from "/agents-url.js";

export const phoneHooks = { composer: null, resume: null, details: null };

function askedHere(a) {
  return (
    document.body.hasAttribute("data-phone-agent") &&
    a.agent === rowOf(st.cur)?.agent
  );
}

export function detailsItem(r, opener) {
  if (!twoScreens()) return [];
  const row = st.root.querySelector(`#agl .agr[data-id="${CSS.escape(r.id)}"]`);
  return [
    {
      label: t("ag.det.menu"),
      onSelect: () => phoneHooks.details(r, row?.offsetParent ? row : opener),
    },
  ];
}

export function paintPhoneScreen() {
  const two = twoScreens();
  const open = two && st.open.some((id) => rowOf(id)?.kind === "agent");
  const agent = open && !st.phoneList;
  const list = two && !agent;
  const entered = agent && !document.body.hasAttribute("data-phone-agent");
  document.body.toggleAttribute("data-phone-agent", agent);
  window.denShell?.approvalHold?.(askedHere);
  if (entered) window.dispatchEvent(new Event("den:approvals-poll"));
  document.body.toggleAttribute("data-phone-list", list);
  paintPhoneBar(list && PAGE !== "terminal");
  if (!two) return;
  for (const id of st.open) {
    const r = rowOf(id);
    const p = st.panes.get(id);
    if (r?.kind !== "agent" || !p) continue;
    phoneHooks.composer?.(r);
    paintReading(r, p);
    paintCard(r, p, phoneHooks.resume);
    p.read.onTick = () => {
      const now = rowOf(id);
      if (now) paintCard(now, p, phoneHooks.resume);
    };
  }
}

export function rememberList() {
  if (!twoScreens() || document.body.hasAttribute("data-phone-agent")) return;
  st.listTop = st.root.querySelector("#agl")?.scrollTop ?? 0;
}

export function phoneBack(id) {
  st.phoneList = true;
  document.activeElement?.blur?.();
  paintPhoneScreen();
  const list = st.root.querySelector("#agl");
  if (!list) return;
  list.scrollTop = st.listTop ?? 0;
  list
    .querySelector(`.agr[data-id="${CSS.escape(id)}"]`)
    ?.focus({ preventScroll: true });
}

export function phoneTermInput(term) {
  const ta = term.textarea;
  if (!ta) return term;
  if (twoScreens()) ta.setAttribute("inputmode", "none");
  else ta.removeAttribute("inputmode");
  return term;
}

window.matchMedia?.(TWO_SCREENS).addEventListener?.("change", () => {
  for (const p of st.panes.values()) phoneTermInput(p.term ?? {});
  paintPhoneScreen();
});
document.addEventListener("click", (e) => {
  const b = e.target.closest?.('button[data-act="back"]');
  if (b) phoneBack(b.closest(".pane")?.dataset.id);
});
watchKeyboard();

const keysReady = (p) =>
  (p.keysReady ||= !!(
    p.replayed &&
    p.typeIn &&
    p.sock?.readyState === WebSocket.OPEN
  ));

export function toggleTermKeys(p) {
  if (!p.keys && !keysReady(p)) {
    p.askedKeys = p.askedKeys
      ? null
      : () => {
          if (!keysReady(p)) return;
          p.askedKeys = null;
          toggleTermKeys(p);
        };
    return;
  }
  if (p.keys) {
    p.keys.remove();
    p.keys = null;
    refit(p);
    return;
  }
  const row = document.createElement("div");
  row.className = "agkeys";
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", t("ag.keys.show"));
  const face = {
    esc: t("ag.keys.escKey"),
    ctrlc: t("ag.keys.ctrlcKey"),
    tab: t("ag.keys.tabKey"),
    enter: t("ag.keys.enterKey"),
    up: "↑",
    down: "↓",
    left: "←",
    right: "→",
  };
  row.innerHTML = TERM_KEYS.map(
    (k) =>
      `<button type="button" class="den-btn" data-key="${k}" aria-label="${esc(t(`ag.keys.${k}`))}">${esc(face[k])}</button>`,
  ).join("");
  row.addEventListener("mousedown", (e) => {
    if (e.target.closest("button")) e.preventDefault();
  });
  row.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-key]");
    if (!b) return;
    const seq = termKeySeq(
      b.dataset.key,
      !!p.term?.modes?.applicationCursorKeysMode,
    );
    if (!seq) return;
    b.dataset.tap = `typeIn=${!!p.typeIn},sock=${p.sock?.readyState},replayed=${!!p.replayed}`;
    p.inputAt = performance.now();
    p.typeIn?.(seq);
  });
  p.keys = row;
  p.el.insertBefore(row, p.composer?.el ?? p.el.querySelector(".agto") ?? null);
  refit(p);
}
