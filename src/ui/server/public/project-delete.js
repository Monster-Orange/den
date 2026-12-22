import { dialogHtml, mountDialog } from "/page-kit/ui/dialog-den.js";
import { stopStacks } from "/project-delete-stacks.js";
import { askKeepOrDelete } from "/project-delete-step.js";

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

export async function askDelete(
  ws,
  { others = [], agents, stacks, onAnswer } = {},
) {
  const dT = (k, v) => window.denShell?.t?.(k, v) ?? k;
  const file = await fetch("/api/workspaces")
    .then((r) => r.json())
    .catch(() => null);
  const rest = file?.focus === ws ? others.filter((w) => w !== ws) : [];
  const on = (w) => Number(file.active.includes(w));
  const next = [...rest].sort((a, b) => on(b) - on(a));
  const empty =
    !agents && !Object.keys(file?.workspaces?.[ws]?.services ?? {}).length;
  const pick = next.length
    ? `<label class="dk-opt"><span>${esc(dT("dlg.cliNext"))} ` +
      `<select id="pd-cli">${next
        .map((w) => `<option value="${esc(w)}">${esc(w)}</option>`)
        .join("")}</select></span></label>`
    : "";
  const html = dialogHtml({
    kind: "confirm",
    id: "pd-dlg",
    ids: { h: "pd-h", m: "pd-m" },
    title: dT("dlg.delProjT", { ws }),
    body:
      `<p class="dk-text" data-what="${empty ? "empty" : "rest"}">` +
      `${esc(dT(empty ? "dlg.delEmpty" : "dlg.delRest"))}</p>` +
      (stacks
        ? `<p class="dk-text" data-what="stacks">${esc(dT("dlg.delStacks"))}</p>`
        : ""),
    extra: pick,
    actions: [
      { label: dT("dlg.cancel"), value: "cancel" },
      { label: dT("dlg.delete"), value: "ok", kind: "danger" },
    ],
  });
  let sure = false;
  let choice = {};
  const picked = (d) => {
    const cliDefault = d.querySelector("#pd-cli")?.value;
    return cliDefault ? { cliDefault } : {};
  };
  await mountDialog(html, {
    focus: '[value="cancel"]',
    onAction: onAnswer
      ? (value, d) => onAnswer(value === "ok", picked(d))
      : undefined,
    onClose: (value, d) => {
      sure = value === "ok";
      if (sure) choice = picked(d);
    },
  }).closed;
  return { sure, choice };
}

function deleteSteps(preview, dir, dT) {
  const list = (rs) => rs.map((r) => `  • ${r.address}`).join("\n");
  return [
    dir && {
      key: "cleanupDirectory",
      scope: "directory",
      title: dT("dlg.dirT"),
      message: dT("dlg.dir", { dir }),
    },
    preview.devManaged?.length > 0 && {
      key: "cleanupDev",
      scope: "dev",
      title: dT("dlg.reposT"),
      message: dT("dlg.devRepos", {
        n: preview.devManaged.length,
        list: list(preview.devManaged),
      }),
    },
    preview.denManaged?.length > 0 && {
      key: "cleanupDen",
      scope: "den",
      title: dT("dlg.reposT"),
      message: dT("dlg.denRepos", {
        n: preview.denManaged.length,
        list: list(preview.denManaged),
      }),
    },
  ].filter(Boolean);
}

export async function deleteProject(name, { dir = null, others = [] } = {}) {
  const dT = (k, v) => window.denShell?.t?.(k, v) ?? k;
  const look = () =>
    fetch(`/api/workspaces/cleanup-preview?name=${encodeURIComponent(name)}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  const looked = await look();
  const preview = looked ?? { devManaged: [], denManaged: [] };
  const unchecked = [{ repo: name, unreadable: true, key: "unchecked" }];
  const found = preview.unpushed ?? { directory: unchecked };
  const fresh = async (scope) => {
    const again = await look();
    return again?.unpushed?.[scope] ?? null;
  };
  const steps = deleteSteps(preview, dir, dT);
  const hasAgents = !!preview.agents?.length;
  const choice = {
    cleanupDirectory: false,
    cleanupDev: false,
    cleanupDen: false,
  };
  const seen = {};
  let agentsChoice = {};
  let cliChoice = {};
  let deleted = false;
  let tried = false;
  const send = async () => {
    tried = true;
    if (preview.stacks && !(await stopStacks(name))) return;
    return window.denShell.busyAction(
      "delete-project",
      (headers) =>
        window.denShell.api(
          "DELETE",
          "/api/workspaces",
          {
            name,
            ...choice,
            deleteUnpushed: seen,
            ...agentsChoice,
            ...cliChoice,
          },
          { headers },
        ),
      {
        button: document.querySelector(
          'dialog[open] button[value="ok"], dialog[open] button[value="go"]',
        ),
        vars: { name },
        onDone: () => (deleted = true),
      },
    );
  };
  const first = await askDelete(name, {
    others,
    agents: hasAgents,
    stacks: preview.stacks,
    onAnswer:
      !hasAgents && !steps.length
        ? (yes, picked) => {
            cliChoice = picked;
            return yes ? send() : undefined;
          }
        : undefined,
  });
  cliChoice = first.choice;
  const sure = first.sure;
  if (!sure) return false;
  if (hasAgents) {
    const { askWorkspaceAgents } = await import("/ws-delete-agents.js");
    const picked = await askWorkspaceAgents({
      ws: name,
      agents: preview.agents,
      others: others.filter((w) => w !== name),
      onGo: steps.length
        ? undefined
        : (c) => {
            agentsChoice = c ?? {};
            return send();
          },
    });
    if (!picked) return false;
    agentsChoice = picked;
  }
  for (const [i, st] of steps.entries()) {
    const last = i === steps.length - 1;
    const answer = await askKeepOrDelete({
      id: `pd-${st.scope}`,
      title: st.title,
      message: st.message,
      work: found[st.scope] ?? [],
      fetchedAt: found.fetched?.[st.scope] ?? null,
      scope: st.scope === "den" ? "den" : st.scope,
      recheck: () => fresh(st.scope),
      onDelete: async (ticked) => {
        choice[st.key] = true;
        seen[st.scope] = ticked.seen;
        if (last) await send();
      },
    });
    choice[st.key] = answer.deleted;
    if (answer.deleted) seen[st.scope] = answer.seen;
  }
  if (!tried) await send().catch((err) => window.denShell.errorToast(err));
  return deleted;
}
