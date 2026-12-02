import { openAgentModeMenu } from "/persona-ui.js";
import { formatTime } from "/kit/time.js";
import {
  PROJECT_COLOURS,
  projectColour,
  projectLabel,
} from "/workspace-picker.js";
import {
  automaticColour,
  chosenColour,
  pickProjectColour,
  saveProjectColour,
} from "/project-colour-picker.js";
import { escR } from "./settings-ui-runtimes.js";
import {
  hubProjectAct,
  hubProjectHtml,
  hubProjectShell,
  wireHubProject,
} from "./settings-ui-hub-project.js";

const PMODES = ["none", "ask", "edits", "auto", "all"];

const DW_MODES = ["persona", "ask", "edits", "auto", "all"];

const modeWords = (m, t) =>
  m && m !== "persona" ? t(`pm.${m}`) : t("dwmode.persona");

export function denWideModeHtml(v, overrides, t) {
  const now = DW_MODES.includes(v) ? v : "persona";
  const btns = DW_MODES.map(
    (m) =>
      `<button type="button" data-dwmode="${m}" aria-pressed="${m === now}">${escR(t(`set.agents.default_mode.o.${m}`))}</button>`,
  ).join("");
  const list = Array.isArray(overrides) ? overrides : [];
  const over = list.length
    ? `${escR(t("dwmode.over", { n: list.length }))} ` +
      list
        .map(
          (ws) =>
            `<a href="/settings?project=${encodeURIComponent(ws)}#workspace.agents_mode">${escR(ws)}</a>`,
        )
        .join(", ")
    : escR(t("dwmode.overNone"));
  return (
    `<div class="seg" role="group" data-dwmode-seg aria-label="${escR(t("set.agents.default_mode"))}">${btns}</div>` +
    `<p class="set-note" data-dw-now>${escR(t("dwmode.now", { m: modeWords(now, t) }))}</p>` +
    `<p class="set-note" data-dw-overrides="${list.length}">${over}</p>`
  );
}

export function renderDenWideMode(host, ctx, api) {
  const t = (k, v) => ctx.shell.t(k, v);
  host.innerHTML = denWideModeHtml(
    api?.value,
    ctx.data?.agents_mode_overrides,
    t,
  );
  host.querySelectorAll("[data-dwmode]").forEach((b) =>
    b.addEventListener("click", () => {
      if (b.getAttribute("aria-pressed") === "true") return;
      api?.save(b.getAttribute("data-dwmode"));
    }),
  );
}

renderDenWideMode.shell = (ctx, row) => {
  const t = (k, v) => ctx.shell.t(k, v);
  const v = ctx.data?.agents_default_mode ?? "persona";
  const now = DW_MODES.includes(v) ? v : "persona";
  const list = Array.isArray(ctx.data?.agents_mode_overrides)
    ? ctx.data.agents_mode_overrides
    : [];
  const href = (ws) => `?settings=agents&project=${encodeURIComponent(ws)}`;
  return [
    {
      kind: "picker",
      id: row.id,
      label: row.label,
      help: row.description,
      style: "seg",
      value: now,
      options: DW_MODES.map((m) => ({
        value: m,
        label: t(`set.agents.default_mode.o.${m}`),
      })),
      source: t("dwmode.now", { m: modeWords(now, t) }),
    },
    {
      kind: "note",
      id: `${row.id}.overrides`,
      html: list.length
        ? `${escR(t("dwmode.over", { n: list.length }))} ` +
          list
            .map(
              (ws) =>
                `<a href="${escR(href(ws))}" data-dn-open="${escR(href(ws))}">${escR(ws)}</a>`,
            )
            .join(", ")
        : escR(t("dwmode.overNone")),
    },
  ];
};

export function projectModeHtml(v, t) {
  const now = v?.mode ?? "none";
  const name = (m) => t(`pm.name.${m}`);
  const btns = PMODES.map(
    (m) =>
      `<button type="button" data-pmode="${m}" aria-pressed="${m === now}">${escR(m === "none" ? t("pmode.none") : t(`pm.${m}`))}</button>`,
  ).join("");
  const agents = Array.isArray(v?.agents) ? v.agents : [];
  const rows = agents
    .map((a) => {
      const vars = {
        name: a.name || a.agent,
        m: name(a.mode),
        src: t(`ag.mode.src.${a.source}`),
      };
      const line = a.running
        ? t("pmode.runsAs", { ...vars, running: name(a.running) })
        : t("pmode.agent", vars);
      return (
        `<li data-pmode-agent="${escR(a.agent)}" data-pmode-source="${escR(a.source)}"${a.running ? ` data-pmode-running="${escR(a.running)}"` : ""}>` +
        `<button type="button" class="pmode-row" data-pmode-pick="${escR(a.agent)}" aria-haspopup="menu" aria-expanded="false" aria-label="${escR(`${line}. ${t("ag.mode.pick", { id: a.name || a.agent })}`)}">` +
        escR(line) +
        (a.stopped
          ? ` <span class="faint">${escR(t("pmode.stopped"))}</span>`
          : "") +
        `</button></li>`
      );
    })
    .join("");
  const n = Number(v?.own) || 0;
  const offer = n
    ? `<div data-pmode-offer="${n}"><button type="button" class="den-btn sm primary" data-pmode-follow>${escR(t("pmode.follow", { n }))}</button></div>`
    : "";
  const dw = modeWords(v?.install, t);
  const status = v?.mode
    ? t("pmode.setHere", { m: modeWords(v.mode, t), dw })
    : t("pmode.following", { m: dw });
  return (
    `<div class="seg" role="group" data-pmode-seg aria-label="${escR(t("set.workspace.agents_mode"))}">${btns}</div>` +
    `<p class="set-note"><span data-pmode-now="${v?.mode ? "project" : "den-wide"}">${escR(status)}</span> ` +
    `<a href="/settings#agents.default_mode" data-pmode-dw>${escR(t("pmode.changeDw"))}</a></p>` +
    (agents.length
      ? `<ul class="set-note" data-pmode-list>${rows}</ul>`
      : `<p class="set-note" data-pmode-none>${escR(t("pmode.noAgents"))}</p>`) +
    offer +
    `<div class="rt-err" role="alert" hidden></div>`
  );
}

export function renderProjectMode(host, ctx) {
  const ws = ctx.workspace;
  if (!ws || ctx.shell?.configInvalid?.() === true) {
    host.innerHTML = "";
    return Promise.resolve();
  }
  const t = (k, v) => ctx.shell.t(k, v);
  const url = `/api/workspaces/${encodeURIComponent(ws)}/agent-modes`;
  const fail = (e, fallback) => {
    const err = host.querySelector(".rt-err");
    if (!err) return;
    err.hidden = false;
    err.textContent = e?.message || fallback;
  };
  const post = (kind, body, button) =>
    ctx.shell.busyAction(
      kind,
      (headers) => ctx.shell.api("POST", url, body, { headers }),
      {
        button,
        ...(kind === "save" ? { toastFast: false } : {}),
        onFail: (e) =>
          fail(e, t(kind === "save" ? "busy.saveF" : "pmode.followF")),
      },
    );
  return ctx.shell
    .api("GET", url)
    .then((v) => {
      host.innerHTML = projectModeHtml(v, t);
      host.querySelectorAll("[data-pmode]").forEach((b) =>
        b.addEventListener("click", () => {
          const m = b.getAttribute("data-pmode");
          if (m === (v?.mode ?? "none")) return;
          return post("save", { mode: m === "none" ? null : m }, b).then(
            (r) => {
              if (r !== undefined && r !== null)
                return renderProjectMode(host, ctx);
            },
          );
        }),
      );
      host.querySelectorAll("[data-pmode-pick]").forEach((b) =>
        b.addEventListener("click", () => {
          const a = (v?.agents ?? []).find(
            (x) => x.agent === b.getAttribute("data-pmode-pick"),
          );
          if (!a) return;
          openAgentModeMenu(
            b,
            {
              workspace: ws,
              agent: a.agent,
              ...(a.name ? { name: a.name } : {}),
              ...(a.source === "own" ? { own: a.mode } : {}),
              ...((v?.mode ?? v?.install)
                ? { project: v.mode ?? v.install }
                : {}),
              ...(a.stopped ? { stopped: true } : {}),
            },
            () => renderProjectMode(host, ctx),
          );
        }),
      );
      const follow = host.querySelector("[data-pmode-follow]");
      follow?.addEventListener("click", () =>
        post("follow-project", { follow: true }, follow).then((r) => {
          if (r !== undefined && r !== null)
            return renderProjectMode(host, ctx);
        }),
      );
    })
    .catch((e) => {
      host.innerHTML = `<p class="set-note" data-pmode-error>${escR(t("pmode.failed"))}</p>`;
    });
}

const modeUrl = (ws) => `/api/workspaces/${encodeURIComponent(ws)}/agent-modes`;

renderProjectMode.shell = async (ctx, row) => {
  const ws = ctx.workspace;
  if (!ws) return [];
  const t = (k, v) => ctx.shell.t(k, v);
  const v = await ctx.shell.api("GET", modeUrl(ws));
  const name = (m) => t(`pm.name.${m}`);
  const dw = modeWords(v?.install, t);
  const agents = Array.isArray(v?.agents) ? v.agents : [];
  const n = Number(v?.own) || 0;
  return [
    {
      kind: "picker",
      id: `${row.id}|mode`,
      label: row.label,
      help: row.description,
      style: "seg",
      value: v?.mode ?? "none",
      options: PMODES.map((m) => ({
        value: m,
        label: m === "none" ? t("pmode.none") : t(`pm.${m}`),
      })),
      source: v?.mode
        ? t("pmode.setHere", { m: modeWords(v.mode, t), dw })
        : t("pmode.following", { m: dw }),
    },
    {
      kind: "list",
      id: `${row.id}.agents`,
      label: t("ag.title"),
      empty: t("pmode.noAgents"),
      rows: agents.map((a) => {
        const vars = {
          name: a.name || a.agent,
          m: name(a.mode),
          src: t(`ag.mode.src.${a.source}`),
        };
        return {
          title: a.running
            ? t("pmode.runsAs", { ...vars, running: name(a.running) })
            : t("pmode.agent", vars),
          ...(a.stopped ? { reason: escR(t("pmode.stopped")) } : {}),
          actions: [
            {
              label: t("ag.mode.pick", { id: a.name || a.agent }),
              action: `${row.id}|pick|${a.agent}`,
            },
          ],
        };
      }),
    },
    ...(n
      ? [
          {
            kind: "action",
            id: `${row.id}.follow`,
            label: t("pmode.follow", { n }),
            buttons: [
              {
                label: t("pmode.follow", { n }),
                primary: true,
                action: `${row.id}|follow`,
              },
            ],
          },
        ]
      : []),
  ];
};

renderProjectMode.act = async (action, ctx, el, value) => {
  const ws = ctx.workspace;
  const [rowId, verb, ...rest] = String(action).split("|");
  if (!ws) return false;
  if (verb === "reload") return true;
  const post = (kind, body) =>
    ctx.shell.busyAction(
      kind,
      (headers) => ctx.shell.api("POST", modeUrl(ws), body, { headers }),
      { button: el instanceof HTMLButtonElement ? el : undefined },
    );
  if (verb === "mode") {
    const r = await post("save", { mode: value === "none" ? null : value });
    return r !== undefined && r !== null;
  }
  if (verb === "follow") {
    const r = await post("follow-project", { follow: true });
    return r !== undefined && r !== null;
  }
  if (verb === "pick") {
    const v = await ctx.shell.api("GET", modeUrl(ws));
    const a = (v?.agents ?? []).find((x) => x.agent === rest.join("|"));
    if (!a) return false;
    const dlg = el?.closest?.("dialog");
    openAgentModeMenu(
      el,
      {
        workspace: ws,
        agent: a.agent,
        ...(a.name ? { name: a.name } : {}),
        ...(a.source === "own" ? { own: a.mode } : {}),
        ...((v?.mode ?? v?.install) ? { project: v.mode ?? v.install } : {}),
        ...(a.stopped ? { stopped: true } : {}),
      },
      () =>
        dlg?.dispatchEvent(
          new CustomEvent("dn:action", {
            bubbles: true,
            detail: { action: `${rowId}|reload`, row: rowId },
          }),
        ),
    );
    return false;
  }
  return false;
};

export function projectMcpHtml(v, t) {
  const servers = Array.isArray(v?.servers) ? v.servers : [];
  if (!servers.length)
    return `<p class="set-note" data-pmcp-none>${escR(t("pmcp.none"))}</p>`;
  return (
    `<ul class="set-note" data-pmcp-list>` +
    servers
      .map((sv) => {
        const n = escR(sv.name);
        return (
          `<li data-pmcp="${n}"><span data-pmcp-text>${escR(t("pmcp.row", { name: sv.name, url: sv.url }))}</span> ` +
          `<button type="button" class="den-btn sm" data-pmcp-edit="${n}" aria-label="${escR(t("pmcp.editL", { name: sv.name }))}">${escR(t("pmcp.edit"))}</button> ` +
          `<button type="button" class="den-btn sm" data-pmcp-remove="${n}" aria-label="${escR(t("pmcp.removeL", { name: sv.name }))}">${escR(t("pmcp.remove"))}</button>` +
          `<div data-pmcp-form="${n}" hidden><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:6px">` +
          `<label>${escR(t("pmcp.url"))} <input type="url" spellcheck="false" autocomplete="off" data-pmcp-url value="${escR(sv.url)}"></label>` +
          `<label>${escR(t("pmcp.bearer"))} <input type="text" spellcheck="false" autocomplete="off" data-pmcp-bearer placeholder="${escR(t("pmcp.bearerKeep"))}"></label>` +
          `<label><input type="checkbox" data-pmcp-nobearer> ${escR(t("pmcp.noBearer"))}</label>` +
          `<button type="button" class="den-btn sm primary" data-pmcp-save>${escR(t("pmcp.save"))}</button>` +
          `<button type="button" class="den-btn sm" data-pmcp-cancel>${escR(t("pmcp.cancel"))}</button>` +
          `</div></div></li>`
        );
      })
      .join("") +
    `</ul>` +
    `<div class="rt-err" role="alert" hidden></div>`
  );
}

export function appFeedsHtml(
  v,
  t,
  fmt = (ms) => new Date(ms).toISOString(),
  edit = false,
) {
  const feeds = Array.isArray(v?.feeds) ? v.feeds : [];
  const problems = Array.isArray(v?.problems) ? v.problems : [];
  const STATES = [
    "connecting",
    "connected",
    "retrying",
    "no_secret",
    "over_limit",
    "no_agent",
    "stopped",
  ];
  const rows = feeds.map((f) => {
    const state = STATES.includes(f.state) ? f.state : "connecting";
    const last =
      typeof f.last_event_at === "number"
        ? t("feed.last", { time: fmt(f.last_event_at) })
        : t("feed.noEvents");
    const waiting = f.unread > 0 ? ` ${t("feed.unread", { n: f.unread })}` : "";
    return (
      `<li data-feed="${escR(f.name)}" data-feed-state="${escR(state)}">` +
      `<span data-feed-text>${escR(t("feed.row", { name: f.name, agent: f.agent, url: f.url }))}</span> ` +
      `<strong data-feed-st>${escR(t(`feed.st.${state}`))}</strong>` +
      ` <span data-feed-last>${escR(last)}${escR(waiting)}</span>` +
      (edit
        ? ` <button type="button" class="den-btn sm" data-feed-remove="${escR(f.name)}" data-feed-agent="${escR(f.agent)}" aria-label="${escR(t("feed.removeL", { name: f.name }))}">${escR(t("feed.remove"))}</button>`
        : "") +
      `</li>`
    );
  });
  const list = rows.length
    ? `<ul class="set-note" data-feed-list>${rows.join("")}</ul>`
    : `<p class="set-note" data-feed-none>${escR(t("feed.none"))}</p>`;
  const bad = problems.length
    ? `<p class="set-note" data-feed-problems>${escR(t("feed.problems", { n: problems.length }))}</p>` +
      `<ul class="set-note">${problems.map((p) => `<li>${escR(p)}</li>`).join("")}</ul>`
    : "";
  return list + bad + (edit ? appFeedAddHtml(v, t) : "");
}

function appFeedAddHtml(v, t) {
  const agents = Array.isArray(v?.agents)
    ? v.agents.filter((a) => typeof a === "string")
    : [];
  if (!agents.length)
    return `<p class="set-note" data-feed-noagents>${escR(t("feed.noAgents"))}</p>`;
  const opts = agents
    .map((a) => `<option value="${escR(a)}">${escR(a)}</option>`)
    .join("");
  return (
    `<div data-feed-add style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:6px">` +
    `<label>${escR(t("feed.name"))} <input type="text" spellcheck="false" autocomplete="off" data-feed-name></label>` +
    `<label>${escR(t("feed.agent"))} <select data-feed-agent-pick>${opts}</select></label>` +
    `<label>${escR(t("feed.url"))} <input type="url" spellcheck="false" autocomplete="off" data-feed-url placeholder="https://"></label>` +
    `<label>${escR(t("feed.bearer"))} <input type="text" spellcheck="false" autocomplete="off" data-feed-bearer placeholder="${escR(t("feed.bearerNone"))}"></label>` +
    `<button type="button" class="den-btn sm primary" data-feed-addbtn>${escR(t("feed.add"))}</button>` +
    `</div><div class="rt-err" role="alert" hidden></div>`
  );
}

export function renderAppFeeds(host, ctx) {
  const ws = ctx.workspace;
  if (!ws || ctx.shell?.configInvalid?.() === true) {
    host.innerHTML = "";
    return Promise.resolve();
  }
  const t = (k, v) => ctx.shell.t(k, v);
  const base = `/api/workspaces/${encodeURIComponent(ws)}/event-feeds`;
  const fail = (e, fallback) => {
    const err = host.querySelector(".rt-err");
    if (!err) return;
    err.hidden = false;
    err.textContent = e?.message || fallback;
  };
  const send = (kind, method, url, body, button, fallback) =>
    ctx.shell
      .busyAction(
        kind,
        (headers) => ctx.shell.api(method, url, body, { headers }),
        { button, onFail: (e) => fail(e, fallback) },
      )
      .then((r) => {
        if (r !== undefined && r !== null) return renderAppFeeds(host, ctx);
      });
  return ctx.shell
    .api("GET", base)
    .then((v) => {
      host.innerHTML = appFeedsHtml(
        v,
        t,
        (ms) => formatTime(new Date(ms).toISOString()),
        true,
      );
      const add = host.querySelector("[data-feed-addbtn]");
      add?.addEventListener("click", () => {
        const val = (sel) => host.querySelector(sel)?.value.trim() ?? "";
        const bearer = val("[data-feed-bearer]");
        return send(
          "add-feed",
          "POST",
          base,
          {
            name: val("[data-feed-name]"),
            agent: val("[data-feed-agent-pick]"),
            url: val("[data-feed-url]"),
            ...(bearer ? { bearer } : {}),
          },
          add,
          t("feed.addF"),
        );
      });
      host.querySelectorAll("[data-feed-remove]").forEach((b) =>
        b.addEventListener("click", async () => {
          const name = b.getAttribute("data-feed-remove");
          const { askConfirm } = await import("/page-kit/ui/dialog-den.js");
          const ok = await askConfirm({
            title: t("feed.rmT"),
            message: t("feed.rmAsk", {
              name,
              project: ws,
              agent: b.getAttribute("data-feed-agent"),
            }),
            okLabel: t("feed.remove"),
            danger: true,
          });
          if (!ok) return;
          return send(
            "remove-feed",
            "DELETE",
            `${base}/${encodeURIComponent(name)}`,
            undefined,
            b,
            t("feed.rmF"),
          );
        }),
      );
    })
    .catch(() => {
      host.innerHTML = `<p class="set-note">${escR(t("feed.failed"))}</p>`;
    });
}

export function renderProjectMcp(host, ctx) {
  const ws = ctx.workspace;
  if (!ws || ctx.shell?.configInvalid?.() === true) {
    host.innerHTML = "";
    return Promise.resolve();
  }
  const t = (k, v) => ctx.shell.t(k, v);
  const base = `/api/workspaces/${encodeURIComponent(ws)}/mcp-servers`;
  const fail = (e, fallback) => {
    const err = host.querySelector(".rt-err");
    if (!err) return;
    err.hidden = false;
    err.textContent = e?.message || fallback;
  };
  const send = (kind, method, name, body, button) =>
    ctx.shell
      .busyAction(
        kind,
        (headers) =>
          ctx.shell.api(method, `${base}/${encodeURIComponent(name)}`, body, {
            headers,
          }),
        {
          button,
          onFail: (e) =>
            fail(e, t(kind === "save" ? "busy.saveF" : "pmcp.rmF")),
        },
      )
      .then((r) => {
        if (r !== undefined && r !== null) return renderProjectMcp(host, ctx);
      });
  return ctx.shell
    .api("GET", base)
    .then((v) => {
      host.innerHTML = projectMcpHtml(v, t);
      host.querySelectorAll("[data-pmcp-edit]").forEach((b) =>
        b.addEventListener("click", () => {
          const name = b.getAttribute("data-pmcp-edit");
          const form = host.querySelector(
            `[data-pmcp-form="${CSS.escape(name)}"]`,
          );
          if (!form) return;
          form.hidden = !form.hidden;
          if (!form.hidden) form.querySelector("[data-pmcp-url]")?.focus();
        }),
      );
      host.querySelectorAll("[data-pmcp-form]").forEach((form) => {
        const name = form.getAttribute("data-pmcp-form");
        const cur = (Array.isArray(v?.servers) ? v.servers : []).find(
          (s) => s.name === name,
        );
        form
          .querySelector("[data-pmcp-cancel]")
          ?.addEventListener("click", () => {
            form.hidden = true;
          });
        const save = form.querySelector("[data-pmcp-save]");
        save?.addEventListener("click", () => {
          const url = form.querySelector("[data-pmcp-url]").value.trim();
          const bearer = form.querySelector("[data-pmcp-bearer]").value.trim();
          const none = form.querySelector("[data-pmcp-nobearer]").checked;
          const body = {
            ...(url && url !== cur?.url ? { url } : {}),
            ...(none ? { bearer: null } : bearer ? { bearer } : {}),
          };
          if (!Object.keys(body).length) {
            form.hidden = true;
            return;
          }
          return send("save", "POST", name, body, save);
        });
      });
      host.querySelectorAll("[data-pmcp-remove]").forEach((b) =>
        b.addEventListener("click", async () => {
          const name = b.getAttribute("data-pmcp-remove");
          const { askConfirm } = await import("/page-kit/ui/dialog-den.js");
          const ok = await askConfirm({
            title: t("pmcp.rmT"),
            message: t("pmcp.rmAsk", { name, project: ws }),
            okLabel: t("pmcp.remove"),
            danger: true,
          });
          if (!ok) return;
          return send("remove-mcp", "DELETE", name, undefined, b);
        }),
      );
    })
    .catch((e) => {
      host.innerHTML = `<p class="set-note" data-pmcp-error>${escR(t("pmcp.failed"))}</p>`;
    });
}

const mcpEditing = new Set();
const mcpUrl = (ws) => `/api/workspaces/${encodeURIComponent(ws)}/mcp-servers`;
const busySend = (ctx, kind, method, url, body, el) =>
  ctx.shell
    .busyAction(
      kind,
      (headers) => ctx.shell.api(method, url, body, { headers }),
      { button: el instanceof HTMLButtonElement ? el : undefined },
    )
    .then((r) => r !== undefined && r !== null);
const formOf = (el) =>
  el instanceof HTMLFormElement ? el : (el?.closest?.("form") ?? null);

renderProjectMcp.shell = async (ctx, row) => {
  const ws = ctx.workspace;
  if (!ws) return [];
  const t = (k, v) => ctx.shell.t(k, v);
  const v = await ctx.shell.api("GET", mcpUrl(ws));
  const servers = Array.isArray(v?.servers) ? v.servers : [];
  const key = (n) => `${ws}/${n}`;
  return [
    {
      kind: "list",
      id: row.id,
      label: row.label,
      help: row.description,
      empty: t("pmcp.none"),
      rows: servers.map((sv) => ({
        title: t("pmcp.row", { name: sv.name, url: sv.url }),
        actions: [
          {
            label: t("pmcp.edit"),
            action: `${row.id}|edit|${sv.name}`,
            attrs: { "aria-label": t("pmcp.editL", { name: sv.name }) },
          },
          {
            label: t("pmcp.remove"),
            danger: true,
            action: `${row.id}|remove|${sv.name}`,
            attrs: { "aria-label": t("pmcp.removeL", { name: sv.name }) },
            confirm: {
              title: t("pmcp.rmT"),
              message: t("pmcp.rmAsk", { name: sv.name, project: ws }),
              okLabel: t("pmcp.remove"),
              danger: true,
            },
          },
        ],
      })),
    },
    ...servers
      .filter((sv) => mcpEditing.has(key(sv.name)))
      .flatMap((sv) => [
        {
          kind: "form",
          id: `${row.id}.edit.${sv.name}`,
          action: "",
          label: t("pmcp.editL", { name: sv.name }),
          attrs: { "data-den-act": `${row.id}|${sv.name}` },
          rows: [
            {
              kind: "text",
              id: `${row.id}.edit.${sv.name}.url`,
              name: "url",
              type: "url",
              label: t("pmcp.url"),
              value: sv.url,
            },
            {
              kind: "text",
              id: `${row.id}.edit.${sv.name}.bearer`,
              name: "bearer",
              type: "text",
              label: t("pmcp.bearer"),
              placeholder: t("pmcp.bearerKeep"),
            },
            {
              kind: "toggle",
              id: `${row.id}.edit.${sv.name}.none`,
              name: "nobearer",
              label: t("pmcp.noBearer"),
              checked: false,
            },
          ],
          submit: t("pmcp.save"),
        },
        {
          kind: "action",
          id: `${row.id}.cancel.${sv.name}`,
          label: "",
          buttons: [
            { label: t("pmcp.cancel"), action: `${row.id}|cancel|${sv.name}` },
          ],
        },
      ]),
  ];
};

renderProjectMcp.act = async (action, ctx, el) => {
  const ws = ctx.workspace;
  if (!ws) return false;
  const [, a, b, ...rest] = String(action).split("|");
  const verb = rest.length || b === "submit" ? "submit" : a;
  const name = verb === "submit" ? a : b;
  const key = `${ws}/${name}`;
  if (verb === "edit") {
    mcpEditing.has(key) ? mcpEditing.delete(key) : mcpEditing.add(key);
    return true;
  }
  if (verb === "cancel") {
    mcpEditing.delete(key);
    return true;
  }
  const url = `${mcpUrl(ws)}/${encodeURIComponent(name)}`;
  if (verb === "remove")
    return busySend(ctx, "remove-mcp", "DELETE", url, undefined, el);
  if (verb !== "submit") return false;
  const f = formOf(el);
  const d = f ? new FormData(f) : new FormData();
  const v = await ctx.shell.api("GET", mcpUrl(ws));
  const cur = (v?.servers ?? []).find((x) => x.name === name);
  const next = String(d.get("url") ?? "").trim();
  const bearer = String(d.get("bearer") ?? "").trim();
  const body = {
    ...(next && next !== cur?.url ? { url: next } : {}),
    ...(d.get("nobearer") ? { bearer: null } : bearer ? { bearer } : {}),
  };
  if (
    Object.keys(body).length &&
    !(await busySend(
      ctx,
      "save",
      "POST",
      url,
      body,
      f?.querySelector('button[type="submit"]'),
    ))
  )
    return false;
  mcpEditing.delete(key);
  return true;
};

renderAppFeeds.shell = async (ctx, row) => {
  const ws = ctx.workspace;
  if (!ws) return [];
  const t = (k, v) => ctx.shell.t(k, v);
  const v = await ctx.shell.api(
    "GET",
    `/api/workspaces/${encodeURIComponent(ws)}/event-feeds`,
  );
  const feeds = Array.isArray(v?.feeds) ? v.feeds : [];
  const problems = Array.isArray(v?.problems) ? v.problems : [];
  const agents = Array.isArray(v?.agents)
    ? v.agents.filter((a) => typeof a === "string")
    : [];
  const STATES = [
    "connecting",
    "connected",
    "retrying",
    "no_secret",
    "over_limit",
    "no_agent",
    "stopped",
  ];
  const fmt = (ms) => formatTime(new Date(ms).toISOString());
  return [
    {
      kind: "list",
      id: row.id,
      label: row.label,
      help: row.description,
      empty: t("feed.none"),
      rows: feeds.map((f) => {
        const state = STATES.includes(f.state) ? f.state : "connecting";
        const last =
          typeof f.last_event_at === "number"
            ? t("feed.last", { time: fmt(f.last_event_at) })
            : t("feed.noEvents");
        const waiting =
          f.unread > 0 ? ` ${t("feed.unread", { n: f.unread })}` : "";
        return {
          title: t("feed.row", { name: f.name, agent: f.agent, url: f.url }),
          reason: escR(`${t(`feed.st.${state}`)} · ${last}${waiting}`),
          attrs: { "data-feed-state": state },
          actions: [
            {
              label: t("feed.remove"),
              danger: true,
              action: `${row.id}|remove|${f.name}`,
              attrs: { "aria-label": t("feed.removeL", { name: f.name }) },
              confirm: {
                title: t("feed.rmT"),
                message: t("feed.rmAsk", {
                  name: f.name,
                  project: ws,
                  agent: f.agent,
                }),
                okLabel: t("feed.remove"),
                danger: true,
              },
            },
          ],
        };
      }),
    },
    ...(problems.length
      ? [
          {
            kind: "note",
            id: `${row.id}.problems`,
            html:
              `<p class="dn-k-h">${escR(t("feed.problems", { n: problems.length }))}</p>` +
              `<ul class="dn-k-h">${problems.map((p) => `<li>${escR(p)}</li>`).join("")}</ul>`,
          },
        ]
      : []),
    agents.length
      ? {
          kind: "form",
          id: `${row.id}.add`,
          action: "",
          label: t("feed.add"),
          attrs: { "data-den-act": row.id },
          rows: [
            {
              kind: "text",
              id: `${row.id}.add.name`,
              name: "name",
              type: "text",
              label: t("feed.name"),
            },
            {
              kind: "picker",
              id: `${row.id}.add.agent`,
              name: "agent",
              style: "select",
              label: t("feed.agent"),
              value: agents[0],
              options: agents.map((a) => ({ value: a, label: a })),
            },
            {
              kind: "text",
              id: `${row.id}.add.url`,
              name: "url",
              type: "url",
              label: t("feed.url"),
              placeholder: "https://",
            },
            {
              kind: "text",
              id: `${row.id}.add.bearer`,
              name: "bearer",
              type: "text",
              label: t("feed.bearer"),
              placeholder: t("feed.bearerNone"),
            },
          ],
          submit: t("feed.add"),
        }
      : {
          kind: "note",
          id: `${row.id}.noagents`,
          html: `<p class="dn-k-h">${escR(t("feed.noAgents"))}</p>`,
        },
  ];
};

renderAppFeeds.act = async (action, ctx, el) => {
  const ws = ctx.workspace;
  if (!ws) return false;
  const base = `/api/workspaces/${encodeURIComponent(ws)}/event-feeds`;
  const [, verb, ...rest] = String(action).split("|");
  if (verb === "remove")
    return busySend(
      ctx,
      "remove-feed",
      "DELETE",
      `${base}/${encodeURIComponent(rest.join("|"))}`,
      undefined,
      el,
    );
  if (verb !== "submit") return false;
  const f = formOf(el);
  const d = f ? new FormData(f) : new FormData();
  const val = (k) => String(d.get(k) ?? "").trim();
  const bearer = val("bearer");
  return busySend(
    ctx,
    "add-feed",
    "POST",
    base,
    {
      name: val("name"),
      agent: val("agent"),
      url: val("url"),
      ...(bearer ? { bearer } : {}),
    },
    f?.querySelector('button[type="submit"]'),
  );
};

export function renderHubProject(host, ctx) {
  const ws = ctx.workspace;
  if (!ws || ctx.shell?.configInvalid?.() === true) {
    host.innerHTML = "";
    return Promise.resolve();
  }
  const t = (k, v) => ctx.shell.t(k, v);
  const url = `/api/workspaces/${encodeURIComponent(ws)}/hub-project`;
  const name = (p) =>
    p.name === p.slug ? escR(p.slug) : `${escR(p.name)} (${escR(p.slug)})`;
  return ctx.shell
    .api("GET", url)
    .then((b) => {
      host.innerHTML = hubProjectHtml(b, t, name);
      wireHubProject(host, ctx, url, t, b);
    })
    .catch((e) => {
      host.innerHTML = `<p class="set-note" data-hubp-error>${escR(t("hubp.failed"))}</p>`;
    });
}

renderHubProject.shell = (ctx, row) => hubProjectShell(ctx, row);
renderHubProject.act = (action, ctx, el, value) =>
  hubProjectAct(action, ctx, el, value);

export function projectOrderHtml(custom, t, href = "/local-dev") {
  return (
    `<div data-porder data-porder-state="${custom ? "mine" : "az"}">` +
    `<p class="set-status">${escR(t(custom ? "ws.order.mine" : "ws.order.az"))}</p>` +
    (custom
      ? `<button type="button" class="den-btn sm" data-porder-reset>${escR(t("ws.order.reset"))}</button> `
      : "") +
    `<a href="${escR(href)}">${escR(t("ws.manage"))}</a>` +
    `<div class="rt-err" role="alert" hidden></div></div>`
  );
}

export function renderProjectOrder(host, ctx) {
  const t = (k, v) => ctx.shell.t(k, v);
  const custom =
    Array.isArray(ctx.data?.shell?.projectOrder) &&
    ctx.data.shell.projectOrder.length > 0;
  host.innerHTML = projectOrderHtml(custom, t);
  host.querySelector("[data-porder-reset]")?.addEventListener("click", () =>
    Promise.resolve(ctx.post({ shell: { projectOrder: null } }))
      .then((ok) => {
        if (!ok) throw new Error(t("pname.failed"));
        if (ctx.data?.shell) ctx.data.shell.projectOrder = [];
        return renderProjectOrder(host, ctx);
      })
      .catch((e) => {
        const err = host.querySelector(".rt-err");
        if (err) {
          err.hidden = false;
          err.textContent = e?.message || t("pname.failed");
        }
      }),
  );
  return Promise.resolve();
}

const PNAME_MAX = 60;

export function projectNameCheck(raw, current) {
  const name = String(raw ?? "").trim();
  if (!name) return { ok: false, why: "empty" };
  if (name.length > PNAME_MAX) return { ok: false, why: "long" };
  if (name === String(current ?? "").trim()) return { ok: false, why: "same" };
  return { ok: true, name };
}

export function hubNamesStale(check, now = Date.now()) {
  const ok = Date.parse(check?.okAt ?? "");
  const fail = Date.parse(check?.failAt ?? "");
  if (Number.isNaN(fail) || (!Number.isNaN(ok) && ok >= fail)) return null;
  if (Number.isNaN(ok)) return "never";
  return Math.max(0, Math.round((now - ok) / 60000));
}

export function projectNameHtml(p, t) {
  const hub = p?.cfg?.hub_project?.name;
  if (typeof hub === "string" && hub.trim()) {
    const stale = hubNamesStale(p?.check, p?.now ?? Date.now());
    const offline =
      stale === null
        ? ""
        : `<p class="set-status" data-pname-offline><span class="rt-dot warn"></span> ${escR(
            stale === "never"
              ? t("pname.offlineNever")
              : t("pname.offline", { n: stale }),
          )}</p>` +
          `<button type="button" class="den-btn sm" data-pname-retry>${escR(t("pname.retry"))}</button>`;
    const ask = p?.cfg?.hub_rename;
    const waiting =
      ask && typeof ask.to === "string" && ask.to
        ? `<div class="pname-held" data-pname-pending><p class="set-status"><span class="rt-dot warn"></span> ${escR(t("pname.pending", { to: ask.to }))}</p>` +
          (typeof ask.url === "string" && /^https?:\/\//.test(ask.url)
            ? `<a class="den-btn sm" href="${escR(ask.url)}" target="_blank" rel="noopener noreferrer" data-pname-open>${escR(t("pname.openHub"))}</a>`
            : "") +
          `</div>`
        : "";
    const off = waiting || stale !== null;
    return (
      `<div data-pname data-pname-state="hub">` +
      `<p class="set-note">${escR(t("pname.hubHelp"))}</p>` +
      `<p class="set-status pname-nm"><strong data-pname-value>${escR(hub.trim())}</strong> ` +
      `<span class="pname-chip" data-pname-chip><i aria-hidden="true"></i>${escR(t("pname.hubChip"))}</span> ` +
      `<button type="button" class="den-btn sm" data-pname-rename${off ? " disabled" : ""}>${escR(t("pname.rename"))}</button></p>` +
      `<div data-pname-slot></div>` +
      waiting +
      offline +
      `</div>`
    );
  }
  const own =
    typeof p?.cfg?.name === "string" && p.cfg.name.trim()
      ? p.cfg.name.trim()
      : String(p?.slug ?? "");
  return (
    `<form data-pname data-pname-state="local" class="pname-form">` +
    `<input id="pname-in" type="text" aria-label="${escR(t("pname.label"))}" data-pname-input value="${escR(own)}" maxlength="${PNAME_MAX}" autocomplete="off"> ` +
    `<button type="submit" class="den-btn sm primary" data-pname-save disabled>${escR(t("pname.save"))}</button>` +
    `<p class="set-note">${escR(t("pname.localHelp"))}</p>` +
    `<div class="rt-err" role="alert" data-pname-err hidden></div>` +
    `<p class="set-note" role="status" data-pname-ok hidden>${escR(t("pname.saved"))}</p></form>`
  );
}

export function pnameRenameHtml(current, t) {
  return (
    `<form class="pname-held" data-pname-ask-form novalidate>` +
    `<label for="pname-new">${escR(t("pname.newName"))}</label>` +
    `<input id="pname-new" type="text" value="${escR(current)}" maxlength="${PNAME_MAX}" autocomplete="off" aria-describedby="pname-new-help">` +
    `<p class="set-note" id="pname-new-help">${escR(t("pname.askHelp"))}</p>` +
    `<div class="rt-err" role="alert" data-pname-ask-err hidden></div>` +
    `<div class="pname-acts"><button type="submit" class="den-btn sm primary" data-pname-ask>${escR(t("pname.ask"))}</button>` +
    `<button type="button" class="den-btn sm" data-pname-cancel>${escR(t("pname.cancel"))}</button></div>` +
    `</form>`
  );
}

function wireHubRename(host, ctx, ws, current, t) {
  const btn = host.querySelector("[data-pname-rename]");
  const slot = host.querySelector("[data-pname-slot]");
  if (!btn || !slot) return;
  const close = () => {
    slot.innerHTML = "";
    btn.hidden = false;
    btn.focus();
  };
  btn.addEventListener("click", () => {
    btn.hidden = true;
    slot.innerHTML = pnameRenameHtml(current, t);
    const form = slot.querySelector("form");
    const input = form.querySelector("input");
    const err = form.querySelector("[data-pname-ask-err]");
    const say = (msg) => {
      err.hidden = !msg;
      err.textContent = msg || "";
    };
    input.focus();
    input.select();
    form.querySelector("[data-pname-cancel]").addEventListener("click", close);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") close();
    });
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const c = projectNameCheck(input.value, current);
      if (!c.ok) {
        if (c.why === "empty") say(t("pname.empty"));
        else if (c.why === "same") close();
        return;
      }
      say("");
      const ask = form.querySelector("[data-pname-ask]");
      ctx.shell
        .busyAction(
          "ask-hub",
          (headers) =>
            ctx.shell.api(
              "POST",
              `/api/workspaces/${encodeURIComponent(ws)}/hub-rename`,
              { name: c.name },
              { headers },
            ),
          {
            button: ask,
            vars: { name: c.name },
            onFail: (x) => say(x?.message || t("pname.askF")),
          },
        )
        .then((r) => {
          if (r !== undefined) return renderProjectName(host, ctx);
        });
    });
  });
}

export function projectColourHtml(data, slug, t) {
  const c = projectColour(data, slug);
  if (!c) return "";
  const said = chosenColour(data, slug)
    ? t(`pc.${c}`)
    : t("pc.autoIs", { colour: t(`pc.${c}`) });
  return (
    `<span class="pcp-now" data-pc-now data-pc="${escR(c)}"><span class="den-pc" aria-hidden="true"></span><span data-pc-said>${escR(said)}</span></span> ` +
    `<button type="button" class="den-btn sm" data-pc-change>${escR(t("pc.change"))}</button>`
  );
}

export function renderProjectColour(host, ctx) {
  const ws = ctx.workspace;
  if (!ws || ctx.shell?.configInvalid?.() === true) {
    host.innerHTML = "";
    return Promise.resolve();
  }
  const t = (k, v) => ctx.shell.t(k, v);
  return ctx.shell.api("GET", "/api/workspaces").then((data) => {
    host.innerHTML = projectColourHtml(data, ws, t);
    const btn = host.querySelector("[data-pc-change]");
    btn?.addEventListener("click", () =>
      pickProjectColour({
        slug: ws,
        name: projectLabel(data, ws),
        data,
        opener: btn,
      }).then((saved) => {
        if (saved) return renderProjectColour(host, ctx);
      }),
    );
  });
}

renderProjectColour.shell = async (ctx, row) => {
  const t = (k, v) => ctx.shell.t(k, v);
  const plain = (status) => ({
    kind: "action",
    id: row.id,
    label: row.label,
    help: row.description,
    status,
    buttons: [],
  });
  const ws = ctx.workspace;
  if (!ws) return plain(t("set.ui.noProject"));
  let data;
  try {
    data = await ctx.shell.api("GET", "/api/workspaces");
  } catch {
    return plain(t("set.ui.rowFailed"));
  }
  const auto = automaticColour(data, ws);
  if (!projectColour(data, ws) || !auto) return plain(t("set.ui.none"));
  return {
    kind: "swatch",
    id: `${row.id}|colour`,
    label: row.label,
    help: row.description,
    value: chosenColour(data, ws) || null,
    auto: { label: t("pc.auto"), value: auto },
    options: PROJECT_COLOURS.map((c) => ({ value: c, label: t(`pc.${c}`) })),
  };
};

renderProjectColour.act = async (action, ctx, el, value) => {
  const [, verb] = String(action).split("|");
  if (verb !== "colour" || !ctx.workspace) return false;
  const picked = PROJECT_COLOURS.includes(value) ? value : "";
  await saveProjectColour(ctx.shell, ctx.workspace, picked, el);
  return false;
};

export function renderProjectName(host, ctx) {
  const ws = ctx.workspace;
  if (!ws || ctx.shell?.configInvalid?.() === true) {
    host.innerHTML = "";
    return Promise.resolve();
  }
  const t = (k, v) => ctx.shell.t(k, v);
  return ctx.shell
    .api("GET", "/api/workspaces")
    .then((b) => {
      const cfg = b?.workspaces?.[ws] ?? {};
      return cfg?.hub_project
        ? ctx.shell
            .api("GET", "/api/hub/names-check")
            .catch(() => null)
            .then((check) => ({ cfg, check }))
        : { cfg, check: null };
    })
    .then(({ cfg, check }) => {
      host.innerHTML = projectNameHtml({ slug: ws, cfg, check }, t);
      wireHubRename(host, ctx, ws, cfg?.hub_project?.name ?? "", t);
      const retry = host.querySelector("[data-pname-retry]");
      retry?.addEventListener("click", () =>
        ctx.shell
          .busyAction(
            "check-hub",
            (headers) =>
              ctx.shell.api("POST", "/api/hub/names-check", {}, { headers }),
            {
              button: retry,
              success: (r) =>
                t(hubNamesStale(r) === null ? "pname.retryS" : "pname.retryF"),
            },
          )
          .then((r) => {
            if (r !== undefined) return renderProjectName(host, ctx);
          }),
      );
      const form = host.querySelector("form[data-pname]");
      if (!form) return;
      const input = form.querySelector("[data-pname-input]");
      const save = form.querySelector("[data-pname-save]");
      const err = form.querySelector("[data-pname-err]");
      const ok = form.querySelector("[data-pname-ok]");
      const start = input.value;
      const say = (msg) => {
        err.hidden = !msg;
        err.textContent = msg || "";
      };
      input.addEventListener("input", () => {
        const c = projectNameCheck(input.value, start);
        save.disabled = !c.ok;
        ok.hidden = true;
        say(c.why === "empty" ? t("pname.empty") : "");
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          input.value = start;
          save.disabled = true;
          say("");
        }
      });
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const c = projectNameCheck(input.value, start);
        if (!c.ok) {
          say(c.why === "empty" ? t("pname.empty") : "");
          return;
        }
        const release = window.denShell?.holdDots?.(save) ?? (async () => {});
        ctx.shell
          .api("POST", "/api/workspaces/rename", {
            oldName: ws,
            newName: c.name,
          })
          .then(() => renderProjectName(host, ctx))
          .then(() => {
            const done = host.querySelector("[data-pname-ok]");
            if (done) done.hidden = false;
          })
          .catch((x) => {
            say(x?.message || t("pname.failed"));
          })
          .finally(release);
      });
    })
    .catch((e) => {
      host.innerHTML = `<p class="set-note">${escR(e?.message || t("pname.failed"))}</p>`;
    });
}

const renaming = new Set();

const fieldOf = (el, name) => {
  const f = el?.tagName === "FORM" ? el : el?.closest?.("form");
  return String(f?.querySelector?.(`[name="${name}"]`)?.value ?? "");
};

async function projectNameOf(ctx, ws) {
  const b = await ctx.shell.api("GET", "/api/workspaces");
  const cfg = b?.workspaces?.[ws] ?? {};
  const check = cfg?.hub_project
    ? await ctx.shell.api("GET", "/api/hub/names-check").catch(() => null)
    : null;
  return { cfg, check };
}

renderProjectName.shell = async (ctx, row) => {
  const ws = ctx.workspace;
  if (!ws || ctx.shell?.configInvalid?.() === true) return [];
  const t = (k, v) => ctx.shell.t(k, v);
  let got;
  try {
    got = await projectNameOf(ctx, ws);
  } catch {
    return {
      kind: "action",
      id: row.id,
      label: row.label,
      help: row.description,
      status: t("set.ui.rowFailed"),
      buttons: [],
    };
  }
  const { cfg, check } = got;
  const hub = cfg?.hub_project?.name;
  if (typeof hub === "string" && hub.trim()) {
    const stale = hubNamesStale(check);
    const ask = cfg?.hub_rename;
    const asked = ask && typeof ask.to === "string" && ask.to ? ask : null;
    const off = !!asked || stale !== null;
    if (off) renaming.delete(ws);
    const status = [
      `${hub.trim()} · ${t("pname.hubChip")}`,
      asked ? t("pname.pending", { to: asked.to }) : "",
      stale === null
        ? ""
        : stale === "never"
          ? t("pname.offlineNever")
          : t("pname.offline", { n: stale }),
    ]
      .filter(Boolean)
      .join(" ");
    return [
      {
        kind: "action",
        id: row.id,
        label: row.label,
        help: t("pname.hubHelp"),
        status,
        buttons: [
          ...(renaming.has(ws)
            ? []
            : [
                {
                  label: t("pname.rename"),
                  action: `${row.id}|rename`,
                  ...(off ? { disabled: true } : {}),
                },
              ]),
          ...(stale === null
            ? []
            : [{ label: t("pname.retry"), action: `${row.id}|retry` }]),
          ...(asked && /^https?:\/\//.test(String(asked.url ?? ""))
            ? [{ label: t("pname.openHub"), href: asked.url }]
            : []),
        ],
      },
      ...(renaming.has(ws)
        ? [
            {
              kind: "form",
              id: `${row.id}.ask`,
              action: "",
              attrs: { "data-den-act": `${row.id}|ask` },
              rows: [
                {
                  kind: "text",
                  id: `${row.id}.ask.name`,
                  name: "name",
                  label: t("pname.newName"),
                  help: t("pname.askHelp"),
                  value: hub.trim(),
                  maxLength: PNAME_MAX,
                  autofocus: true,
                },
              ],
              submit: t("pname.ask"),
              cancel: { label: t("pname.cancel"), action: `${row.id}|cancel` },
            },
          ]
        : []),
    ];
  }
  const own =
    typeof cfg?.name === "string" && cfg.name.trim() ? cfg.name.trim() : ws;
  return {
    kind: "form",
    id: `${row.id}.form`,
    action: "",
    label: row.label,
    attrs: { "data-den-act": row.id },
    rows: [
      {
        kind: "text",
        id: `${row.id}.name`,
        name: "name",
        label: t("pname.label"),
        help: t("pname.localHelp"),
        value: own,
        maxLength: PNAME_MAX,
        required: true,
      },
    ],
    submit: t("pname.save"),
  };
};

renderProjectName.act = async (action, ctx, el) => {
  const ws = ctx.workspace;
  if (!ws) return false;
  const t = (k, v) => ctx.shell.t(k, v);
  const [, verb, sub] = String(action).split("|");
  if (verb === "rename") {
    renaming.add(ws);
    return true;
  }
  if (verb === "cancel") {
    renaming.delete(ws);
    return true;
  }
  if (verb === "retry") {
    const r = await ctx.shell.busyAction(
      "check-hub",
      (headers) =>
        ctx.shell.api("POST", "/api/hub/names-check", {}, { headers }),
      {
        success: (x) =>
          t(hubNamesStale(x) === null ? "pname.retryS" : "pname.retryF"),
      },
    );
    return r !== undefined;
  }
  if (verb === "ask" && sub === "submit") {
    const { cfg } = await projectNameOf(ctx, ws);
    const c = projectNameCheck(
      fieldOf(el, "name"),
      cfg?.hub_project?.name ?? "",
    );
    if (!c.ok) {
      if (c.why === "empty") throw new Error(t("pname.empty"));
      if (c.why === "same") renaming.delete(ws);
      return c.why === "same";
    }
    const r = await ctx.shell.busyAction(
      "ask-hub",
      (headers) =>
        ctx.shell.api(
          "POST",
          `/api/workspaces/${encodeURIComponent(ws)}/hub-rename`,
          { name: c.name },
          { headers },
        ),
      { vars: { name: c.name } },
    );
    if (r === undefined) return false;
    renaming.delete(ws);
    return true;
  }
  if (verb !== "submit") return false;
  const { cfg } = await projectNameOf(ctx, ws);
  const start =
    typeof cfg?.name === "string" && cfg.name.trim() ? cfg.name.trim() : ws;
  const c = projectNameCheck(fieldOf(el, "name"), start);
  if (!c.ok) {
    if (c.why === "empty") throw new Error(t("pname.empty"));
    return false;
  }
  try {
    await ctx.shell.busyAction("save", (headers) =>
      ctx.shell.api(
        "POST",
        "/api/workspaces/rename",
        { oldName: ws, newName: c.name },
        { headers },
      ),
    );
  } catch (x) {
    throw new Error(x?.message || t("pname.failed"));
  }
  return true;
};

export function addressHtml(w, t) {
  const now = w?.url
    ? `<p class="set-status" data-addr-now>${escR(t("addr.now", { url: w.url }))}</p>`
    : `<p class="set-status" data-addr-now><span class="rt-dot warn"></span> ${escR(t("addr.unset"))}</p>`;
  const loop =
    w?.url && w.loopback
      ? `<p class="set-status" data-addr-loopback><span class="rt-dot bad"></span> ${escR(t("addr.loopback", { url: w.url }))}</p>`
      : "";
  const offer = w?.offer
    ? `<div class="set-inline"><button type="button" class="den-btn sm primary" data-addr-adopt="${escR(w.offer)}">${escR(t("addr.adopt", { alias: w.offer }))}</button></div>`
    : "";
  return (
    now +
    loop +
    offer +
    `<form data-addr class="set-inline" novalidate>` +
    `<label class="sr-only" for="addr-in">${escR(t("addr.label"))}</label>` +
    `<input id="addr-in" type="url" data-addr-in value="${escR(w?.url ?? "")}" placeholder="https://__DEN_CLI__.local.example.com" autocomplete="off" spellcheck="false">` +
    `<button type="submit" class="den-btn sm" data-addr-save>${escR(t("addr.check"))}</button>` +
    `</form>` +
    `<p class="set-note" data-addr-note role="status" hidden></p>`
  );
}

export function renderAddress(host, ctx) {
  const t = (k, v) => ctx.shell.t(k, v);
  return ctx.shell
    .api("GET", "/api/web-url")
    .then((w) => {
      host.innerHTML = addressHtml(w, t);
      const form = host.querySelector("form[data-addr]");
      const input = form.querySelector("[data-addr-in]");
      const btn = form.querySelector("[data-addr-save]");
      const note = host.querySelector("[data-addr-note]");
      const say = (msg, bad) => {
        note.hidden = !msg;
        note.textContent = msg || "";
        note.classList.toggle("bad", !!bad);
      };
      const adoptBtn = host.querySelector("[data-addr-adopt]");
      adoptBtn?.addEventListener("click", () => {
        const url = adoptBtn.getAttribute("data-addr-adopt");
        say("");
        ctx.shell
          .busyAction(
            "check-address",
            (headers) =>
              ctx.shell.api("POST", "/api/web-url/adopt", { url }, { headers }),
            {
              button: adoptBtn,
              vars: { url },
              success: (r) => t("addr.adopted", { url: r?.url ?? url }),
              onFail: (x) => say(x?.message || t("addr.notSaved"), true),
            },
          )
          .then((r) => {
            if (r === undefined) return;
            return renderAddress(host, ctx).then(() => {
              const n = host.querySelector("[data-addr-note]");
              if (n) {
                n.hidden = false;
                n.textContent = t("addr.adopted", { url: r?.url ?? url });
              }
            });
          });
      });
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const url = input.value.trim();
        if (!url) return say(t("addr.empty"), true);
        say("");
        input.disabled = true;
        ctx.shell
          .busyAction(
            "check-address",
            (headers) =>
              ctx.shell.api("POST", "/api/web-url", { url }, { headers }),
            {
              button: btn,
              vars: { url },
              success: (r) => t("addr.saved", { url: r?.url ?? url }),
              onFail: (x) => say(x?.message || t("addr.notSaved"), true),
            },
          )
          .then((r) => {
            if (r === undefined) return;
            return renderAddress(host, ctx).then(() => {
              const n = host.querySelector("[data-addr-note]");
              if (n) {
                n.hidden = false;
                n.textContent = t("addr.saved", { url: r?.url ?? url });
              }
            });
          })
          .finally(() => {
            input.disabled = false;
          });
      });
    })
    .catch((e) => {
      host.innerHTML = `<p class="set-note">${escR(e?.message || t("addr.notSaved"))}</p>`;
    });
}

let addrSaid = null;

renderAddress.shell = async (ctx, row) => {
  const t = (k, v) => ctx.shell.t(k, v);
  const base = { id: row.id, label: row.label, help: row.description };
  let w;
  try {
    w = await ctx.shell.api("GET", "/api/web-url");
  } catch {
    return {
      kind: "action",
      ...base,
      status: t("set.ui.rowFailed"),
      buttons: [],
    };
  }
  const said = addrSaid;
  addrSaid = null;
  const now = [
    w?.url ? "" : t("addr.unset"),
    w?.url && w.loopback ? t("addr.loopback", { url: w.url }) : "",
  ]
    .filter(Boolean)
    .join(" ");
  return {
    kind: "form",
    id: row.id,
    action: "",
    attrs: { "data-den-act": row.id },
    rows: [
      {
        kind: "text",
        id: `${row.id}.url`,
        name: "url",
        label: row.label,
        help: [row.description, said && !said.bad ? said.text : now]
          .filter(Boolean)
          .join(" "),
        value: w?.url ?? "",
        placeholder: "https://__DEN_CLI__.local.example.com",
      },
    ],
    submit: t("addr.check"),
    ...(w?.offer
      ? {
          aside: {
            label: t("addr.adopt", { alias: w.offer }),
            action: `${row.id}|adopt|${w.offer}`,
            danger: false,
          },
        }
      : {}),
    ...(said?.bad ? { error: said.text } : {}),
  };
};

renderAddress.act = async (action, ctx, el) => {
  const t = (k, v) => ctx.shell.t(k, v);
  const [, verb, ...rest] = String(action).split("|");
  const f = el?.closest?.("form") ?? el;
  const adopt = verb === "adopt";
  if (!adopt && verb !== "submit") return false;
  const url = adopt
    ? rest.join("|")
    : String(new FormData(f).get("url") ?? "").trim();
  if (!url) {
    addrSaid = { text: t("addr.empty"), bad: true };
    return true;
  }
  const done = adopt ? "addr.adopted" : "addr.saved";
  const r = await ctx.shell
    .busyAction(
      "check-address",
      (headers) =>
        ctx.shell.api(
          "POST",
          adopt ? "/api/web-url/adopt" : "/api/web-url",
          { url },
          { headers },
        ),
      {
        button: adopt
          ? el
          : (f?.querySelector?.('button[type="submit"]') ?? undefined),
        vars: { url },
        success: (x) => t(done, { url: x?.url ?? url }),
        onFail: (x) => {
          addrSaid = { text: x?.message || t("addr.notSaved"), bad: true };
        },
      },
    )
    .catch((x) => {
      addrSaid = { text: x?.message || t("addr.notSaved"), bad: true };
      return undefined;
    });
  if (r !== undefined)
    addrSaid = { text: t(done, { url: r?.url ?? url }), bad: false };
  return true;
};

export function hubUncoveredHtml(list, t) {
  const un = Array.isArray(list) ? list : [];
  if (!un.length) return "";
  const seen = new Set();
  const orgs = un
    .map((u) => u.org)
    .filter((o) => {
      const k = String(o).toLowerCase();
      return seen.has(k) ? false : (seen.add(k), true);
    });
  return (
    `<div data-hubp-uncovered>` +
    un
      .map(
        (u) =>
          `<p class="set-status" data-hubp-unseen="${escR(u.repo)}"><span class="rt-dot warn"></span> ${escR(t("hubp.cantSee", { repo: u.repo }))}</p>`,
      )
      .join("") +
    orgs
      .map((org) => {
        const k = String(org).toLowerCase();
        const href = un.find(
          (u) => String(u.org).toLowerCase() === k && u.installUrl,
        )?.installUrl;
        return href && /^https:\/\/github\.com\//.test(href)
          ? `<a class="den-btn sm primary" data-hubp-give="${escR(org)}" href="${escR(href)}" target="_blank" rel="noopener noreferrer">${escR(t("hubp.giveAccess", { org }))}</a> `
          : "";
      })
      .join("") +
    `</div>`
  );
}
