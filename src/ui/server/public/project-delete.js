import { askConfirm } from "/page-kit/ui/dialog-den.js";

// Delete a project: confirm, then its agents, then its folder and repos,
// each Delete or Keep. The last dialog's own button sends (issue 1054).
// Returns true when the project was deleted.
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
  let deleted = false;
  let tried = false;
  const send = () => {
    tried = true;
    // busy-ok: sent from the last dialog's button, which the kit dialog holds
    return window.denShell
      .api("DELETE", "/api/workspaces", {
        name,
        ...choice,
        ...agentsChoice,
      })
      .then(() => (deleted = true));
  };
  const sure = await askConfirm({
    title: dT("dlg.delProjT"),
    message: dT("dlg.delProj", { ws: name }),
    okLabel: dT("dlg.delete"),
    danger: true,
    onAnswer:
      !hasAgents && !steps.length
        ? (yes) => (yes ? send() : undefined)
        : undefined,
  });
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
