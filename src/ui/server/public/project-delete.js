import {
  askConfirm,
  dialogHtml,
  mountDialog,
} from "/page-kit/ui/dialog-den.js";

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

export function projectRetired(res) {
  const name = res?.deactivated;
  if (!name) return;
  const sh = window.denShell;
  sh.toastAction(
    sh.t("pj.retired", { name }),
    sh.t("toast.undo"),
    () =>
      turnOnProject(name, "activate")
        .then(() => location.reload())
        .catch(sh.errorToast),
    15000,
  );
}

export async function turnOnProject(name, action, button) {
  const release = window.denShell?.holdDots?.(button);
  try {
    const res = await fetch("/api/workspaces", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, action }),
    });
    projectRetired(await res.json());
  } finally {
    release?.();
  }
}

export async function askDelete(ws, { others = [], onAnswer } = {}) {
  const dT = (k, v) => window.denShell?.t?.(k, v) ?? k;
  const file = await fetch("/api/workspaces")
    .then((r) => r.json())
    .catch(() => null);
  const next = file?.focus === ws ? others.filter((w) => w !== ws) : [];
  const words = {
    title: dT("dlg.delProjT"),
    message: dT("dlg.delProj", { ws }),
  };
  if (!next.length) {
    const sure = await askConfirm({
      ...words,
      okLabel: dT("dlg.delete"),
      danger: true,
      onAnswer: onAnswer ? (yes) => onAnswer(yes, {}) : undefined,
    });
    return { sure, choice: {} };
  }
  const html = dialogHtml({
    kind: "confirm",
    id: "pd-dlg",
    ids: { h: "pd-h" },
    title: words.title,
    body: `<p class="dk-text">${esc(words.message)}</p>`,
    extra:
      `<label class="dk-opt"><span>${esc(dT("dlg.cliNext"))} ` +
      `<select id="pd-cli">${next
        .map((w) => `<option value="${esc(w)}">${esc(w)}</option>`)
        .join("")}</select></span></label>`,
    actions: [
      { label: dT("dlg.cancel"), value: "cancel" },
      { label: dT("dlg.delete"), value: "ok", kind: "danger" },
    ],
  });
  let sure = false;
  let choice = {};
  const picked = (d) => ({ cliDefault: d.querySelector("#pd-cli").value });
  await mountDialog(html, {
    focus: '[value="cancel"]',
    onAction: (value, d) =>
      value === "ok" && onAnswer ? onAnswer(true, picked(d)) : undefined,
    onClose: (value, d) => {
      sure = value === "ok";
      if (sure) choice = picked(d);
    },
  }).closed;
  return { sure, choice };
}

export async function deleteProject(name, { dir = null, others = [] } = {}) {
  const dT = (k, v) => window.denShell?.t?.(k, v) ?? k;
  const preview = await fetch(
    `/api/workspaces/cleanup-preview?name=${encodeURIComponent(name)}`,
  )
    .then((r) => r.json())
    .catch(() => ({ devManaged: [], denManaged: [] }));
  const list = (rs) => rs.map((r) => `  • ${r.address}`).join("\n");
  const steps = [
    dir && {
      key: "cleanupDirectory",
      title: dT("dlg.dirT"),
      message: dT("dlg.dir", { dir }),
    },
    preview.devManaged?.length > 0 && {
      key: "cleanupDev",
      title: dT("dlg.reposT"),
      message: dT("dlg.devRepos", {
        n: preview.devManaged.length,
        list: list(preview.devManaged),
      }),
    },
    preview.denManaged?.length > 0 && {
      key: "cleanupDen",
      title: dT("dlg.reposT"),
      message: dT("dlg.denRepos", {
        n: preview.denManaged.length,
        list: list(preview.denManaged),
      }),
    },
  ].filter(Boolean);
  const hasAgents = !!preview.agents?.length;
  const choice = {
    cleanupDirectory: false,
    cleanupDev: false,
    cleanupDen: false,
  };
  let agentsChoice = {};
  let cliChoice = {};
  let deleted = false;
  let tried = false;
  const send = () => {
    tried = true;
    return window.denShell.busyAction(
      "delete-project",
      (headers) =>
        window.denShell.api(
          "DELETE",
          "/api/workspaces",
          { name, ...choice, ...agentsChoice, ...cliChoice },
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
    choice[st.key] = await askConfirm({
      title: st.title,
      message: st.message,
      okLabel: dT("dlg.delete"),
      cancelLabel: dT("dlg.keep"),
      danger: true,
      onAnswer: last
        ? (yes) => {
            choice[st.key] = yes;
            return send();
          }
        : undefined,
    });
  }
  if (!tried) await send().catch((err) => window.denShell.errorToast(err));
  return deleted;
}
