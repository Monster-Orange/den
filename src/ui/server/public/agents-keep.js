import { agentPath, api, t } from "/agents-core.js";
import { askConfirm } from "/page-kit/ui/dialog-den.js";
import { lossList } from "/agent-loss.js";
import { refresh } from "/agents-data.js";
import { displayName } from "/agents-rows.js";

const keepLabel = (r) => t(r.ends ? "ag.keep.item" : "ag.keep.off");

export async function toggleKeep(r, button) {
  const run = (headers) =>
    api(
      "PUT",
      "/api/agents/rotation",
      {
        scope: "agent",
        target: r.agent,
        key: "on_pr_merged",
        value: !r.ends,
      },
      { headers },
    );
  try {
    await window.denShell.busyAction("save", run, { button });
  } catch {
    return;
  }
  await refresh();
}

export function keepButtonHtml(r, esc) {
  if (r.standing) return "";
  return `<button type="button" class="den-btn sm" data-agd="keep">${esc(keepLabel(r))}</button>`;
}

export function keepItems(r, opener) {
  if (r.kind !== "agent" || r.standing) return [];
  return [
    {
      label: keepLabel(r),
      onSelect: () => void toggleKeep(r, opener),
    },
  ];
}

export function restartResumeItem(r) {
  const on = !!r.resumesOnRestart;
  return {
    label: t("ag.rr.item"),
    checked: on,
    ...(r.resumeOnRestart === undefined ? { tag: t("ag.rr.default") } : {}),
    onSelect: () => void setRestartResume(r, !on),
  };
}

async function setRestartResume(r, on) {
  try {
    // busy-ok: a check in the closed menu saves on select; the toast answers
    await api("POST", agentPath(r, "settings"), { resumeOnRestart: on });
    window.denShell?.toast?.(
      t(on ? "ag.rr.on" : "ag.rr.off", { id: displayName(r) }),
    );
  } catch (err) {
    window.denShell?.errorToast?.(err);
  }
  await refresh();
}

export async function mayLose(rows) {
  const lose = lossList(rows);
  if (!lose.length) return true;
  const said = lose.map(
    (l) =>
      `${l.agent}: ${l.loses.map((c) => t(`ag.keep.why.${c}`)).join(", ")}`,
  );
  return askConfirm({
    title: t("ag.lose.title"),
    message: said.join("; "),
    okLabel: t("ag.remove"),
    danger: true,
  });
}
