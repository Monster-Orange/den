export function rowActsHtml(n, tr, esc) {
  return (
    (n.undo?.approval
      ? `<button type="button" class="den-btn" data-bell="setting-undo" data-ap="${esc(n.undo.approval)}">${esc(tr("bell.undo"))}</button>`
      : "") +
    (n.resume?.agent
      ? `<button type="button" class="den-btn" data-bell="agent-resume" data-ws="${esc(n.resume.workspace)}" data-agent="${esc(n.resume.agent)}">${esc(tr("bell.resume"))}</button>`
      : "") +
    (n.pair
      ? `<span class="den-bell-acts">` +
        pairButton("allow", " primary", n.pair, tr, esc) +
        pairButton("deny", "", n.pair, tr, esc) +
        `<a href="/settings#agents.account_pairs" class="den-bell-page">${esc(tr("bell.accountPairSettings"))}</a></span>`
      : "")
  );
}

function pairButton(choice, cls, pair, tr, esc) {
  return `<button type="button" class="den-btn${cls}" data-bell="account-pair" data-choice="${choice}" data-from="${esc(String(pair.from))}" data-to="${esc(String(pair.to))}">${esc(tr(`set.agents.account_pairs.o.${choice}`))}</button>`;
}

const ACTS = {
  "account-pair": (el) => ({
    name: "account-pair",
    path: "/api/agents/account-pairs/decide",
    body: {
      from: Number(el.dataset.from),
      to: Number(el.dataset.to),
      choice: el.dataset.choice,
    },
    vars: {},
  }),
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
