import { formatTime } from "/kit/time.js";

const MAIN = ["up", "down", "restart"];
const told = new Set();
const ending = new Set();

const t = (k, v) => window.denShell?.t?.(k, v) ?? k;

export function runLine(run) {
  if (ending.has(run.address)) return t("svc.wt.restoring");
  if (run.starting) return t("svc.wt.starting", { agent: run.agent });
  return t(run.mainRan ? "svc.wt.from" : "svc.wt.fromIdle", {
    agent: run.agent,
    time: formatTime(new Date(run.endsAt).toISOString(), { style: "time" }),
  });
}

export function cardOf(pane, address) {
  const name = [...pane.querySelectorAll("[data-svpanel-open]")].find((b) => {
    const at = b.dataset.svpanelOpen;
    return at === address || at === address.split("/")[0];
  });
  return name?.closest(".service-card") ?? null;
}

const el = (tag, className, text) =>
  Object.assign(document.createElement(tag), {
    className,
    textContent: text,
  });

async function end(address, button, repaint) {
  ending.add(address);
  try {
    await window.denShell.busyAction(
      "worktree-end",
      (headers) =>
        window.denShell.api(
          "POST",
          "/api/worktree-runs/end",
          { service: address },
          { headers },
        ),
      { button, vars: { service: address } },
    );
  } finally {
    ending.delete(address);
    repaint();
  }
}

export function paintRuns(pane, runs, failures, repaint) {
  for (const n of pane.querySelectorAll("[data-wt]")) n.remove();
  for (const b of pane.querySelectorAll("[data-wt-hidden]")) {
    b.hidden = false;
    delete b.dataset.wtHidden;
  }
  for (const run of runs) {
    const card = cardOf(pane, run.address);
    if (!card) continue;
    const row = card.querySelector(".cmd-row");
    for (const b of row.querySelectorAll("[data-cmd]"))
      if (MAIN.includes(b.dataset.cmd)) {
        b.hidden = true;
        b.dataset.wtHidden = "1";
      }
    const note = el("div", "wt-note", "");
    note.dataset.wt = run.starting ? "starting" : "running";
    note.append(
      el("span", "badge branch", run.branch),
      el("p", "wt-line", runLine(run)),
    );
    row.before(note);
    const stop = el("button", "cmd-btn", t("svc.wt.end"));
    stop.type = "button";
    stop.dataset.wt = "end";
    stop.disabled = ending.has(run.address) || !!run.starting;
    stop.addEventListener("click", () => end(run.address, stop, repaint));
    row.prepend(stop);
  }
  for (const f of failures) {
    const service = f.address;
    const vars = { service, agent: f.agent, error: f.error };
    if (f.kind === "start" && !told.has(f.id)) {
      told.add(f.id);
      window.denShell?.toastAction?.(
        t(f.mainBack ? "svc.wt.noStartBack" : "svc.wt.noStart", vars),
        t("svc.logs"),
        () => cardOf(pane, service)?.querySelector(".logs-btn")?.click(),
        10_000,
      );
    }
    if (f.mainBack !== false) continue;
    const card = cardOf(pane, service);
    if (!card) continue;
    const red = el("p", "wt-red", t("svc.wt.mainDown", vars));
    red.dataset.wt = "main-down";
    card.querySelector(".cmd-row").before(red);
  }
}

export function watchRuns(pane) {
  let last = { runs: [], failures: [] };
  const repaint = () => paintRuns(pane, last.runs, last.failures, repaint);
  const poll = async () => {
    if (document.hidden) return;
    const r = await fetch("/api/worktree-runs")
      .then((x) => x.json())
      .catch(() => null);
    if (!r?.ok) return;
    last = { runs: r.runs, failures: r.failures ?? [] };
    repaint();
  };
  new MutationObserver(() => {
    if (!pane.querySelector("[data-wt]")) repaint();
  }).observe(pane, { childList: true });
  poll();
  setInterval(poll, 5_000);
}
