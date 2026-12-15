export function rowActsHtml(n, tr, esc) {
  return (
    (n.undo?.approval
      ? `<button type="button" class="den-btn" data-bell="setting-undo" data-ap="${esc(n.undo.approval)}">${esc(tr("bell.undo"))}</button>`
      : "") +
    (n.resume?.agent
      ? `<button type="button" class="den-btn" data-bell="agent-resume" data-ws="${esc(n.resume.workspace)}" data-agent="${esc(n.resume.agent)}">${esc(tr("bell.resume"))}</button>`
      : "")
  );
}

const ACTS = {
  "setting-undo": (el) =>
    el.dataset.ap && {
      name: "setting-undo",
      path: "/api/settings/undo",
      body: { approval: el.dataset.ap },
      vars: {},
    },
  "agent-resume": (el) => ({
    name: "agent-resume",
    path: `/api/workspaces/${encodeURIComponent(el.dataset.ws)}/agents/${encodeURIComponent(el.dataset.agent)}/resume`,
    body: {},
    vars: { id: el.dataset.agent },
  }),
};

export async function runRowAct(what, el) {
  if (!Object.hasOwn(ACTS, what)) return false;
  const act = ACTS[what](el);
  if (!act) return true;
  const shell = window.denShell;
  const run = (headers) => shell.api("POST", act.path, act.body, { headers });
  try {
    if (shell?.busyAction)
      await shell.busyAction(act.name, run, { button: el, vars: act.vars });
    else await run({});
  } catch (err) {
    shell?.errorToast?.(err);
  }
  return true;
}
