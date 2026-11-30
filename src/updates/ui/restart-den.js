
const t = (key, vars) => window.denShell?.t?.(key, vars) ?? key;
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

async function serverInfo() {
  try {
    const r = await fetch("/api/server-info", {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (r.status !== 200) return null;
    return await r.json();
  } catch {
    return null;
  }
}

async function confirmRestart() {
  const { dialogHtml, mountDialog } = await import("/page-kit/ui/dialog-den.js");
  const html = dialogHtml({
    kind: "confirm",
    id: "rd-dlg",
    ids: { h: "rd-h" },
    className: "rd-dlg",
    attrs: { "data-state": "confirm" },
    title: t("rd.title"),
    body:
      `<p>${esc(t("rd.keepsHead"))}</p>` +
      `<ul><li>${esc(t("rd.keepsAgents"))}</li><li>${esc(t("rd.keepsServices"))}</li></ul>` +
      `<p>${esc(t("rd.pausesHead"))}</p>` +
      `<ul><li>${esc(t("rd.pausesLive"))}</li></ul>`,
    actions: [
      {
        label: t("rd.cancel"),
        value: "cancel",
        attrs: { "data-rd": "cancel" },
      },
      {
        label: t("rd.go"),
        value: "go",
        kind: "primary",
        attrs: { "data-rd": "go" },
      },
    ],
  });
  const h = mountDialog(html, { focus: '[data-rd="go"]' });
  return (await h.closed) === "go";
}

let running = null;

export function restartDen({
  confirm = true,
  before = null,
  post = true,
  from = undefined,
} = {}) {
  if (running) return running;
  running = (async () => {
    if (confirm && !(await confirmRestart())) return null;
    const was = before ?? (await serverInfo());
    const { busyAction } = await import("/page-kit/ui/busy-den.js");
    return busyAction(
      "restart-den",
      (headers) => {
        if (!post) return Promise.resolve({});
        const api = window.denShell?.api;
        const body = from ? { from } : {};
        if (api) return api("POST", "/api/web/restart", body, { headers });
        return Promise.reject(new Error("restart needs the page's shell"));
      },
      { before: was ?? undefined },
    );
  })().finally(() => {
    running = null;
  });
  return running;
}

if (typeof window !== "undefined") window.denRestart = restartDen;
