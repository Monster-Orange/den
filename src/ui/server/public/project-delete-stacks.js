import { dialogHtml, mountDialog } from "/page-kit/ui/dialog-den.js";

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

const STYLE = `
#pd-stacks{border:1px solid var(--warn);border-left-width:4px}
#pd-stacks h2{color:var(--warn)}
#pd-stacks code{font-family:var(--mono);font-size:var(--fs-s);background:var(--sunken);padding:1px 6px;border-radius:4px;font-variant-ligatures:none}
`;

function ensureStyle() {
  if (document.getElementById("pds-style")) return;
  const s = document.createElement("style");
  s.id = "pds-style";
  s.textContent = STYLE;
  document.head.append(s);
}

async function askRetry(ws, { stacks, dockerAnswered }) {
  const dT = (k, v) => window.denShell?.t?.(k, v) ?? k;
  const n = stacks.length;
  const form = n === 1 ? "1" : "N";
  const title = dockerAnswered ? "dlg.stkRun" : "dlg.stkMay";
  const names = stacks.map((s) => `<code>${esc(s)}</code>`).join(", ");
  const line = [
    esc(dT(`dlg.stkLine${form}`, { names: "\u0000" })).replace("\u0000", names),
    dockerAnswered ? "" : esc(dT("dlg.stkDocker")),
    esc(dT(`dlg.stkData${form}`)),
  ]
    .filter(Boolean)
    .join(" ");
  ensureStyle();
  const html = dialogHtml({
    kind: "confirm",
    id: "pd-stacks",
    ids: { h: "pds-h", m: "pds-m" },
    title: dT(`${title}${form}`, { ws, n }),
    body:
      `<p class="dk-text" data-docker="${dockerAnswered ? "yes" : "no"}">` +
      `${line}</p>`,
    actions: [{ label: dT("dlg.stkRetry"), value: "ok" }],
  });
  let again = false;
  await mountDialog(html, {
    focus: '[value="ok"]',
    onClose: (value) => (again = value === "ok"),
  }).closed;
  return again;
}

export async function stopStacks(name) {
  for (;;) {
    let held = null;
    await window.denShell.busyAction(
      "delete-project",
      (headers) =>
        window.denShell
          .api(
            "DELETE",
            "/api/workspaces",
            { name, stacksOnly: true },
            { headers },
          )
          .catch((e) => {
            if (e.code !== "stacks_running") throw e;
            held = e.data;
          }),
      {
        button: document.querySelector(
          'dialog[open] button[value="ok"], dialog[open] button[value="go"]',
        ),
        vars: { name },
        skipDone: () => true,
      },
    );
    if (!held) return true;
    if (!(await askRetry(name, held))) return false;
  }
}
