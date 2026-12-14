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

async function showProject(name) {
  if (!name) return;
  const release = window.denShell?.holdDots?.(null);
  try {
    await window.denShell.api("POST", "/api/scope", { scope: name });
    await (await import("/page-frame/ui/header.js")).refreshWorkspacePill();
  } finally {
    release?.();
  }
}

export async function projectRetired(res) {
  const name = res?.deactivated;
  if (!name) return;
  const sh = window.denShell;
  await showProject(res.slug ?? res.focus).catch(sh.errorToast);
  sh.toastAction(
    sh.t("pj.retired", { name }),
    sh.t("toast.undo"),
    () =>
      turnOnProject(name, "use")
        .then(() => showProject(name))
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
    await projectRetired(await res.json());
  } finally {
    release?.();
  }
}

export async function askDelete(ws, { others = [], agents, onAnswer } = {}) {
  const dT = (k, v) => window.denShell?.t?.(k, v) ?? k;
  const file = await fetch("/api/workspaces")
    .then((r) => r.json())
    .catch(() => null);
  const rest = file?.focus === ws ? others.filter((w) => w !== ws) : [];
  const real = rest.filter((w) => w !== "default");
  const offerDefault =
    rest.includes("default") &&
    (real.length > 0 || file.active.includes("default"));
  const next = offerDefault ? [...real, "default"] : real;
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
      `${esc(dT(empty ? "dlg.delEmpty" : "dlg.delRest"))}</p>`,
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
    agents: hasAgents,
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
