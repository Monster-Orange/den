import { restartDen } from "/updates/ui/restart-den.js";
import { redrawSettings, undoToast } from "/page-kit/ui/action-den.js";
import {
  SETUP_TOKEN_CMD,
  accountLine,
  accountName,
  applyKeepRunning,
  keepTokenHtml,
  keepTokenLine,
} from "./settings-ui-access.js";
import { escR } from "./settings-ui-runtimes.js";
import { gapNote, keyringNote } from "./keyring-note.js";

const SEP = "|";
const said = new Map();

const fieldOf = (el, name) => {
  const f = el?.tagName === "FORM" ? el : el?.closest?.("form");
  return String(f?.querySelector?.(`[name="${name}"]`)?.value ?? "");
};

const ownRows = (v) => v.runtime !== "den-claude" || v.accounts.length > 1;

globalThis.document?.addEventListener("click", (e) => {
  const go = e.target?.closest?.("dialog [data-keep-token-go]");
  if (!go) return;
  e.preventDefault();
  const pane = go.closest("section[data-pane]") ?? go.closest("dialog");
  const id = go.closest("[data-keep-row]")?.dataset.keepRow ?? "";
  const to =
    pane.querySelector(
      `form[data-den-act="${id}${SEP}token"] input[name="token"]`,
    ) ||
    pane.querySelector(
      `form[data-den-act^="${id}${SEP}acct${SEP}den-claude${SEP}"] input[name="token"]`,
    );
  to?.scrollIntoView({ block: "center" });
  to?.focus();
});

const note = (id, text, html) => ({
  kind: "note",
  id,
  html: `<p class="dn-k-h">${html ?? escR(text)}</p>`,
});

const tokenField = (id, label, set, t) => ({
  kind: "text",
  id,
  name: "token",
  type: "password",
  mono: true,
  label,
  value: "",
  required: true,
  ...(set ? { placeholder: t("acct.setUnknown") } : {}),
});

function accountRowsOf(row, list, t) {
  return (list || []).flatMap((v) => {
    const vendor = v.account || v.name;
    const accts = ownRows(v) ? v.accounts : [];
    return [
      {
        kind: "list",
        id: `${row.id}.acct.${v.runtime}`,
        label: t("acct.title", { vendor }),
        rows: accts.map((a, i) => {
          const l = accountLine(a, t);
          return {
            title: accountName(a, t, vendor),
            reason: escR(a.first ? `${l.text} ${t("acct.first")}` : l.text),
            actions: [
              {
                label: "↑",
                action: [row.id, "up", v.runtime, a.id].join(SEP),
                attrs: {
                  "aria-label": t("acct.up"),
                  ...(i === 0 ? { disabled: "" } : {}),
                },
              },
              {
                label: "↓",
                action: [row.id, "down", v.runtime, a.id].join(SEP),
                attrs: {
                  "aria-label": t("acct.down"),
                  ...(i === accts.length - 1 ? { disabled: "" } : {}),
                },
              },
            ],
          };
        }),
      },
      ...accts.map((a) => ({
        kind: "form",
        id: `${row.id}.acct.${v.runtime}.${a.id}`,
        action: "",
        attrs: {
          "data-den-act": [row.id, "acct", v.runtime, a.id].join(SEP),
        },
        rows: [
          tokenField(
            `${row.id}.acct.${v.runtime}.${a.id}.token`,
            t("acct.tokenLabel", { name: accountName(a, t, vendor) }),
            a?.configured === true,
            t,
          ),
        ],
        submit: t("acct.tokenSave"),
      })),
      {
        kind: "action",
        id: `${row.id}.acct.${v.runtime}.add`,
        label: t("acct.title", { vendor }),
        buttons: [
          {
            label: t("acct.add", { vendor }),
            action: [row.id, "add", v.runtime].join(SEP),
          },
        ],
      },
    ];
  });
}

export async function keepRunningShell(ctx, row) {
  const t = (k, v) => ctx.shell.t(k, v);
  const d = ctx.data;
  if (!d || typeof d !== "object")
    return {
      kind: "action",
      id: row.id,
      label: row.label,
      help: row.description,
      buttons: [],
      status: t("set.ui.rowFailed"),
    };
  const on = d.keep_running_after_logout === true;
  const mode = d.service_mode;
  const pending = mode && (mode === "always") !== on;
  const signin = d.agent_signin;
  const line = keepTokenLine(signin, t);
  const claude = (d.agent_accounts || []).find(
    (v) => v.runtime === "den-claude",
  );
  const legacy = !(claude && ownRows(claude));
  const last = said.get(row.id);
  said.delete(row.id);
  return [
    {
      kind: "toggle",
      id: `${row.id}${SEP}on`,
      label: row.label,
      help: row.description,
      instant: true,
      checked: on,
    },
    ...(d.keep_running_unset === true
      ? [note(`${row.id}.offer`, t("keep.offer"))]
      : []),
    ...(on
      ? [
          note(`${row.id}.warn`, t("keep.warn")),
          {
            ...note(
              `${row.id}.token`,
              "",
              `<span data-keep-row="${escR(row.id)}" data-keep-token="${escR(line.state)}">${keepTokenHtml(line, signin, t)}</span>`,
            ),
            alert: Boolean(line.go),
          },
          {
            kind: "action",
            id: `${row.id}.setup`,
            label: t("keep.setup"),
            help: SETUP_TOKEN_CMD,
            buttons: [{ label: t("keep.copy"), action: `${row.id}${SEP}copy` }],
          },
          ...(signin?.no_store
            ? [note(`${row.id}.nostore`, t("keep.noStore"))]
            : legacy
              ? [
                  {
                    kind: "form",
                    id: `${row.id}.tokenform`,
                    action: "",
                    attrs: { "data-den-act": `${row.id}${SEP}token` },
                    rows: [
                      tokenField(
                        `${row.id}.tokenform.token`,
                        t("keep.tokenLabel"),
                        signin?.configured === true,
                        t,
                      ),
                    ],
                    submit: t("keep.tokenSave"),
                    ...(line.state === "missing"
                      ? {}
                      : {
                          aside: {
                            label: t("keep.tokenClear"),
                            action: `${row.id}${SEP}clear`,
                            danger: true,
                            confirm: {
                              title: t("keep.clearTitle"),
                              body: t("keep.clearAsk"),
                              okLabel: t("keep.clearOk"),
                              danger: true,
                            },
                          },
                        }),
                  },
                ]
              : []),
          ...accountRowsOf(row, d.agent_accounts, t),
        ]
      : []),
    ...(last || pending
      ? [note(`${row.id}.said`, last || t("keep.pending"))]
      : []),
  ];
}

const buttonOf = (el) =>
  el?.tagName === "FORM"
    ? (el.querySelector('button[type="submit"]') ?? undefined)
    : el?.tagName === "BUTTON"
      ? el
      : undefined;

const busy = (ctx, kind, method, url, body, el, slot) =>
  ctx.shell.busyAction(
    kind,
    (headers) => ctx.shell.api(method, url, body, { headers }),
    { button: buttonOf(el), slot },
  );

const failed = (ctx, e) =>
  new Error(
    keyringNote(e, (k, v) => ctx.shell.t(k, v)) ||
      ctx.shell.t("set.ui.saveFailed"),
  );

async function accountsAct(verb, rest, ctx, el, rowId) {
  const t = (k, v) => ctx.shell.t(k, v);
  const d = ctx.data;
  let url = "";
  let body = null;
  let before = null;
  if (verb === "add") {
    url = "/api/agents/accounts";
    body = { runtime: rest[0] };
  } else if (verb === "acct" && rest[2] === "submit") {
    const token = fieldOf(el, "token");
    if (!token.trim()) return false;
    url = "/api/agents/accounts/token";
    body = { runtime: rest[0], account: rest[1], token };
  } else if (verb === "up" || verb === "down") {
    const v = (d.agent_accounts || []).find((x) => x.runtime === rest[0]);
    const ids = (v?.accounts || []).map((a) => a.id);
    const i = ids.indexOf(rest[1]);
    const j = verb === "up" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= ids.length) return false;
    before = { runtime: rest[0], order: [...ids] };
    [ids[i], ids[j]] = [ids[j], ids[i]];
    url = "/api/agents/accounts/order";
    body = { runtime: rest[0], order: ids };
  } else return false;
  let r;
  try {
    const slot = before ? `accounts:${before.runtime}` : undefined;
    r = await busy(ctx, "save", "POST", url, body, el, slot);
  } catch (e) {
    throw failed(ctx, e);
  }
  if (r?.ok) {
    d.agent_accounts = r.accounts;
    if (before)
      undoToast({
        id: `accounts:${before.runtime}`,
        text: t("acct.moved"),
        anchor: el,
        slot: `accounts:${before.runtime}`,
        run: (headers) => ctx.shell.api("POST", url, before, { headers }),
        after: (back) => {
          d.agent_accounts = back.accounts ?? d.agent_accounts;
          redrawSettings(rowId);
        },
      });
    return true;
  }
  if (r === undefined) return false;
  throw failed(ctx);
}

export async function keepRunningAct(action, ctx, el, value) {
  const t = (k, v) => ctx.shell.t(k, v);
  const [rowId, verb, ...rest] = String(action).split(SEP);
  const d = (ctx.data ??= {});
  if (verb === "reload") return true;
  if (verb === "copy") {
    void globalThis.navigator?.clipboard?.writeText(SETUP_TOKEN_CMD);
    return false;
  }
  if (verb === "on") {
    const on = value === true;
    const mode = d.service_mode;
    const r = await applyKeepRunning(on, {
      post: (body) =>
        ctx.shell.busyAction(
          "keep-running",
          (headers) =>
            ctx.shell.api("POST", "/api/keep-running-after-logout", body, {
              headers,
            }),
          {
            button: el,
            success: (x) =>
              x?.needsSudo
                ? t("keep.needs")
                : x?.applied
                  ? t("keep.s")
                  : t("busy.saveS"),
          },
        ),
      askSudo: async (need) =>
        (await import("/page-frame/ui/topbar.js")).askSudo(need),
      waitBack: () => restartDen({ post: false }),
    }).catch(() => ({ state: "failed" }));
    if (r.state === "applied" || r.state === "saved") {
      d.keep_running_after_logout = on;
      if (r.mode) d.service_mode = r.mode;
    }
    said.set(
      rowId,
      r.state === "applied"
        ? t(on ? "keep.onNow" : "keep.offNow")
        : r.state === "saved"
          ? t(mode ? "keep.saved" : "keep.noService")
          : r.state === "refused"
            ? t("keep.refused")
            : t("keep.failed"),
    );
    said.set(rowId, said.get(rowId) + gapNote(r.gaps, t));
    return true;
  }
  if (verb === "token" && rest[0] === "submit") {
    const token = fieldOf(el, "token");
    if (!token.trim()) return false;
    let r;
    try {
      r = await busy(
        ctx,
        "save",
        "POST",
        "/api/agents/signin-token",
        { token },
        el,
      );
    } catch (e) {
      if (e?.code !== "no_secrets_store") throw failed(ctx, e);
      r = { code: "no_secrets_store" };
    }
    if (r?.ok) d.agent_signin = r.signin;
    else if (r?.code === "no_secrets_store")
      d.agent_signin = { ...d.agent_signin, no_store: true };
    else if (r !== undefined) throw failed(ctx);
    return true;
  }
  if (verb === "clear") {
    const r = await busy(
      ctx,
      "clear-token",
      "DELETE",
      "/api/agents/signin-token",
    ).catch((e) => {
      if (e?.code === "no_secrets_store")
        d.agent_signin = { ...d.agent_signin, no_store: true };
      return null;
    });
    if (r?.ok) d.agent_signin = r.signin;
    return true;
  }
  return accountsAct(verb, rest, ctx, el, rowId);
}
