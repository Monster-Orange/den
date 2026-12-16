import { redrawSettings, undoToast } from "/page-kit/ui/action-den.js";
import { wireCombo } from "/page-kit/ui/combobox.js";
import {
  ROT_KEYS,
  ROT_SCOPES,
  escR,
  rotPickItems,
  rotTargetName,
  rotationHtml,
  rotationValue,
  withArticle,
} from "./settings-ui-runtimes.js";
import { hubUncoveredHtml, renderHubProject } from "./settings-ui-projects.js";
import { restartDen } from "/updates/ui/restart-den.js";
import {
  HUB_FLASH,
  hubAddressProblem,
  hubConnectWords,
  hubHtml,
  offerRestart,
  takeHubFlash,
  wireHubAddress,
} from "./settings-ui-hub.js";
import { L } from "./settings-common.js";

export const HUBP_CREATE = "__create";
const HUBP_NAME_MAX = 80;
const HUBP_POLL_MS = 5000;

export const HUB_PICK_HREF = "/settings#agents.hub_link_all";

const hubHostOf = (u) => String(u || "").replace(/^https?:\/\//, "");

export function hubProjectHtml(b, t, name) {
  const ws = String(b?.project ?? "");
  const st = (dot, text) =>
    `<p class="set-status"><span class="rt-dot ${dot}"></span> ${escR(text)}</p>`;
  if (!b?.connected)
    return (
      `<div data-hubp data-hubp-state="offline">` +
      st("warn", t("hubp.noHub")) +
      `<a class="den-btn sm primary" href="/settings#agents.hub">${escR(t("hubp.connectBtn"))}</a></div>`
    );
  const linked = b.hub;
  const why = (w) => (w === "repo" ? t("hubp.whyRepo") : t("hubp.whyName"));
  const sugg = (b.suggestions || []).filter((p) => p.id !== linked?.id);
  const rest = (b.projects || []).filter(
    (p) => p.id !== linked?.id && !sugg.some((x) => x.id === p.id),
  );
  const opts =
    (sugg.length
      ? `<optgroup label="${escR(t("hubp.suggested"))}">${sugg
          .map(
            (p, i) =>
              `<option value="${escR(p.id)}"${!linked && i === 0 ? " selected" : ""}>${name(p)}: ${escR(why(p.why))}</option>`,
          )
          .join("")}</optgroup>`
      : "") +
    (rest.length
      ? `<optgroup label="${escR(t("hubp.others"))}">${rest
          .map((p) => `<option value="${escR(p.id)}">${name(p)}</option>`)
          .join("")}</optgroup>`
      : "");
  const own = String(b?.name || ws).slice(0, HUBP_NAME_MAX);
  const createOpt = (on) =>
    `<option value="${HUBP_CREATE}"${on ? " selected" : ""}>${escR(t("hubp.createOpt", { name: own }))}</option>`;
  const newName = (on) =>
    `<div class="hubp-new" data-hubp-newrow${on ? "" : " hidden"}>` +
    `<label for="hubp-new">${escR(t("hubp.newName"))}</label> ` +
    `<input id="hubp-new" type="text" value="${escR(own)}" maxlength="${HUBP_NAME_MAX}" autocomplete="off"></div>`;
  const unlinkBtn = linked
    ? `<button type="button" class="den-btn sm" data-hubp-action="unlink">${escR(t("hubp.unlink"))}</button>`
    : "";
  const picker = (label, btn, primary) =>
    !linked
      ? `<form class="hubp-pick" data-hubp-form>` +
        `<label for="hubp-sel">${escR(label)}</label> ` +
        `<select id="hubp-sel">${createOpt(!sugg.length)}${opts}</select> ` +
        newName(!sugg.length) +
        `<button type="submit" class="den-btn sm${primary ? " primary" : ""}" data-hubp-action="link">${escR(sugg.length ? btn : t("hubp.create"))}</button>` +
        `</form>`
      : opts
        ? `<form class="hubp-pick" data-hubp-form>` +
          `<label for="hubp-sel">${escR(label)}</label> ` +
          `<select id="hubp-sel">${opts}</select> ` +
          `<button type="submit" class="den-btn sm${primary ? " primary" : ""}" data-hubp-action="link">${escR(btn)}</button>` +
          unlinkBtn +
          `</form>`
        : `<p class="set-note">${escR(t(linked ? "hubp.noOther" : "hubp.none"))}</p>` +
          (unlinkBtn ? `<p>${unlinkBtn}</p>` : "");
  const tail =
    hubUncoveredHtml(b.uncovered, t) +
    (b.error ? `<p class="set-note">${escR(b.error)}</p>` : "") +
    `<div class="rt-err" role="alert" hidden></div></div>`;
  if (linked) {
    const hubName = linked.name || linked.slug;
    return (
      `<div data-hubp data-hubp-state="linked">` +
      `<div class="hubp-pair" data-hubp-pair>` +
      `<div><small>${escR(t("hubp.sideProject"))}</small><b>${escR(ws)}</b></div>` +
      `<span aria-hidden="true">↔</span>` +
      `<div><small>${escR(t("hubp.sideHub"))}</small><b data-hubp-name>${name(linked)}</b></div></div>` +
      `<p class="set-note">${escR(t("hubp.linkedWhen"))}</p>` +
      `<p class="set-note" data-hubp-byid>${escR(t("hubp.byId"))}</p>` +
      `<p class="set-note">${escR(t("hubp.does", { project: ws, hub: hubName }))}</p>` +
      `<details class="hubp-more" data-hubp-more><summary>${escR(t("hubp.more"))}</summary>` +
      `<p class="set-note">${escR(t("hubp.moreNote"))}</p>` +
      picker(t("hubp.switchL"), t("hubp.switch"), false) +
      `<p class="set-note">${escR(t("hubp.unlinkDoes", { project: ws, hub: hubName }))}</p>` +
      `<p class="set-note">${escR(t("hubp.cliL"))} <code>__DEN_CLI__ hub link -p ${escR(ws)}</code></p>` +
      `</details>` +
      tail
    );
  }
  const ask = b.create && typeof b.create === "object" ? b.create : null;
  if (ask && !ask.outcome) {
    const url =
      typeof ask.url === "string" && /^https?:\/\//.test(ask.url)
        ? ask.url
        : "";
    const who =
      b.owner === true
        ? `<p class="set-note">${escR(t("hubp.youAllow", { project: ws }))}</p>` +
          (url
            ? `<a class="den-btn sm primary" href="${escR(url)}" target="_blank" rel="noopener noreferrer" data-hubp-allow>${escR(t("hubp.allowBtn"))}</a>`
            : "")
        : `<p class="set-note">${escR(
            b.company
              ? t("hubp.ownerMust", { company: b.company, project: ws })
              : t("hubp.ownerMustAny", { project: ws }),
          )}</p>`;
    return (
      `<div data-hubp data-hubp-state="creating">` +
      st("warn", t("hubp.asked", { name: ask.name, project: ws })) +
      who +
      tail
    );
  }
  const ended =
    ask?.outcome === "declined" || ask?.outcome === "superseded"
      ? `<p class="set-note" data-hubp-ended>${escR(
          t(ask.outcome === "declined" ? "hubp.declined" : "hubp.ended", {
            name: ask.name,
          }),
        )}</p>`
      : "";
  const away =
    b.elsewhere && typeof b.elsewhere === "object" ? b.elsewhere : null;
  if (away)
    return (
      `<div data-hubp data-hubp-state="elsewhere">` +
      st(
        "warn",
        t("hubp.elsewhere", {
          project: ws,
          name: String(away.name || ""),
          host: hubHostOf(away.origin),
          company: String(away.company || ""),
          nowHost: hubHostOf(away.now?.origin),
          nowCompany: String(away.now?.company || ""),
        }),
      ) +
      picker(
        t("hubp.linkProject", { project: ws }),
        t("hubp.relink"),
        true,
      ).replace(
        "</form>",
        `<button type="button" class="den-btn sm" data-hubp-action="unlink">${escR(t("hubp.unlink"))}</button></form>`,
      ) +
      tail
    );
  if (b.pick)
    return (
      `<div data-hubp data-hubp-state="pick">` +
      st("warn", t("hubp.waiting", { project: ws })) +
      `<a class="den-btn sm primary" href="${HUB_PICK_HREF}">${escR(t("hubp.pickBtn"))}</a>` +
      tail
    );
  return (
    `<div data-hubp data-hubp-state="unlinked">` +
    st("warn", t("hubp.notLinked", { project: ws })) +
    ended +
    picker(t("hubp.linkProject", { project: ws }), t("hubp.link"), true) +
    `<p class="set-note">${escR(t("hubp.scope", { project: ws }))}</p>` +
    tail
  );
}

export function wireHubProject(host, ctx, url, t, b) {
  const err = (msg) => {
    const e = host.querySelector(".rt-err");
    if (!e) return;
    e.hidden = !msg;
    e.textContent = msg || "";
  };
  const put = (hub, pressed) => {
    host.querySelectorAll("button, select").forEach((x) => (x.disabled = true));
    err("");
    return hubpPut(ctx, url, hub, pressed)
      .then(() => renderHubProject(host, ctx))
      .catch((e) => {
        host
          .querySelectorAll("button, select")
          .forEach((x) => (x.disabled = false));
        err(e?.message || t("hubp.failed"));
      });
  };
  const sel = host.querySelector("#hubp-sel");
  const nameIn = host.querySelector("#hubp-new");
  const newRow = host.querySelector("[data-hubp-newrow]");
  const go = host.querySelector('[data-hubp-form] [data-hubp-action="link"]');
  const createOpt = sel?.querySelector(`option[value="${HUBP_CREATE}"]`);
  const sync = () => {
    const on = sel?.value === HUBP_CREATE;
    if (newRow) newRow.hidden = !on;
    if (go && createOpt) go.textContent = t(on ? "hubp.create" : "hubp.link");
  };
  sel?.addEventListener("change", () => {
    err("");
    sync();
  });
  nameIn?.addEventListener("input", () => {
    if (createOpt)
      createOpt.textContent = t("hubp.createOpt", {
        name: nameIn.value.replace(/\s+/g, " ").trim() || b?.name || "",
      });
  });
  host.querySelector("[data-hubp-form]")?.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const v = sel?.value;
    if (v === HUBP_CREATE) {
      const nm = String(nameIn?.value ?? "")
        .replace(/\s+/g, " ")
        .trim();
      if (!nm) return err(t("hubp.nameEmpty"));
      if (nm.length > HUBP_NAME_MAX) return err(t("hubp.nameLong"));
      err("");
      return hubpCreate(ctx, url, nm, go, (x) =>
        err(x?.message || t("hubp.createF")),
      ).then((r) => {
        if (r !== undefined && r !== null) return renderHubProject(host, ctx);
      });
    }
    if (v) put(v, go);
  });
  if (host.querySelector('[data-hubp-state="creating"]')) {
    clearTimeout(host._hubpPoll);
    host._hubpPoll = setTimeout(() => {
      if (
        host.isConnected &&
        host.querySelector('[data-hubp-state="creating"]')
      )
        renderHubProject(host, ctx);
    }, HUBP_POLL_MS);
  }
  const unlinkBtn = host.querySelector('[data-hubp-action="unlink"]');
  unlinkBtn?.addEventListener("click", () => {
    const redraw = () => renderHubProject(host, ctx);
    void hubpUnlink(ctx, url, String(b?.project ?? ""), unlinkBtn, redraw).then(
      (ok) => ok && redraw(),
    );
  });
}

export const hubpUi = { undo: undoToast };

const hubSlot = (project) => `hub-link:${project}`;

async function hubpUnlink(ctx, url, project, el, after) {
  let prev = null;
  const button = el?.tagName === "BUTTON" ? el : undefined;
  const done = await ctx.shell.busyAction(
    "hub-unlink",
    async (headers) => {
      prev ??= (await ctx.shell.api("GET", url))?.hub ?? null;
      return ctx.shell.api("PUT", url, { hub: null }, { headers });
    },
    { button, slot: hubSlot(project), vars: { project }, toastFast: false },
  );
  if (done === undefined || done === null) return false;
  if (prev?.id)
    hubpUi.undo({
      id: `hub-unlink:${project}`,
      text: ctx.shell.t("hubp.unlinked", {
        project,
        hub: prev.name || prev.slug,
      }),
      anchor: el,
      slot: hubSlot(project),
      run: (headers) =>
        ctx.shell.api("PUT", url, { hub: prev.id }, { headers }),
      after,
    });
  return true;
}

async function hubpPut(ctx, url, hub, pressed) {
  const button = pressed?.tagName === "BUTTON" ? pressed : undefined;
  const project = decodeURIComponent(url.split("/").at(-2));
  const done = await ctx.shell.busyAction(
    "link",
    (headers) => ctx.shell.api("PUT", url, { hub }, { headers }),
    {
      button,
      slot: hubSlot(project),
      vars: { project },
      quietFail: true,
      inlineError: true,
      toastFast: false,
    },
  );
  if (done === undefined || done === null) throw new Error("");
}

function hubpCreate(ctx, url, name, button, onFail) {
  return ctx.shell.busyAction(
    "create-hub",
    (headers) =>
      ctx.shell.api(
        "POST",
        url.replace(/\/hub-project$/, "/hub-create"),
        { name },
        { headers },
      ),
    { button, vars: { name }, onFail },
  );
}

const hubpUrl = (ws) => `/api/workspaces/${encodeURIComponent(ws)}/hub-project`;

export async function hubProjectShell(ctx, row) {
  const t = (k, v) => ctx.shell.t(k, v);
  const head = {
    kind: "action",
    id: row.id,
    label: row.label,
    help: row.description,
    buttons: [],
  };
  const ws = ctx.workspace;
  if (!ws) return { ...head, status: t("set.ui.noProject") };
  if (ctx.shell?.configInvalid?.() === true) return head;
  let b;
  try {
    b = (await ctx.shell.api("GET", hubpUrl(ws))) || {};
  } catch {
    return { ...head, status: t("hubp.failed") };
  }
  const lines = (...xs) => xs.filter(Boolean).join(" ");
  if (!b.connected)
    return {
      ...head,
      status: t("hubp.noHub"),
      buttons: [{ label: t("hubp.connectBtn"), href: "/settings#agents.hub" }],
    };
  const un = Array.isArray(b.uncovered) ? b.uncovered : [];
  const orgs = [
    ...new Map(un.map((u) => [String(u.org).toLowerCase(), u])).values(),
  ];
  const tail = [
    ...(un.length || b.error
      ? [
          {
            kind: "action",
            id: `${row.id}|seen`,
            label: t("hubp.sideHub"),
            status: lines(
              ...un.map((u) => t("hubp.cantSee", { repo: u.repo })),
              b.error ? t("hubp.failed") : "",
            ),
            buttons: orgs
              .map((u) => ({
                org: u.org,
                href: un.find(
                  (x) =>
                    String(x.org).toLowerCase() ===
                      String(u.org).toLowerCase() && x.installUrl,
                )?.installUrl,
              }))
              .filter((x) => /^https:\/\/github\.com\//.test(x.href || ""))
              .map((x) => ({
                label: t("hubp.giveAccess", { org: x.org }),
                href: x.href,
                primary: true,
              })),
          },
        ]
      : []),
  ];
  const linked = b.hub;
  const sugg = (b.suggestions || []).filter((p) => p?.id);
  const rest = (b.projects || []).filter(
    (p) => p?.id && !sugg.some((x) => x.id === p.id),
  );
  if (linked?.id && ![...sugg, ...rest].some((p) => p.id === linked.id))
    rest.unshift(linked);
  const item = (p, hint) => ({
    value: String(p.id),
    label: p.name || p.slug,
    ...(hint ? { hint } : {}),
  });
  const groups = [
    {
      id: "suggested",
      label: t("hubp.suggested"),
      items: sugg.map((p) =>
        item(p, t(p.why === "repo" ? "hubp.whyRepo" : "hubp.whyName")),
      ),
    },
    {
      id: "others",
      label: t("hubp.others"),
      items: rest.map((p) =>
        item(p, p.name && p.name !== p.slug ? p.slug : ""),
      ),
    },
  ].filter((g) => g.items.length);
  const others = groups.some((g) =>
    g.items.some((i) => i.value !== String(linked?.id ?? "")),
  );
  const pick = (label, help) => ({
    kind: "searchpicker",
    id: `${row.id}|pick`,
    label,
    ...(help ? { help } : {}),
    value: linked?.id ? String(linked.id) : null,
    groups,
    ...(linked?.id ? { clearLabel: t("hubp.unlink") } : {}),
  });
  const own = String(b.name || ws).slice(0, HUBP_NAME_MAX);
  const create = {
    kind: "form",
    id: `${row.id}.create`,
    label: t("hubp.createOpt", { name: own }),
    action: "",
    attrs: { "data-den-act": row.id },
    rows: [
      {
        kind: "text",
        id: `${row.id}.name`,
        name: "name",
        label: t("hubp.newName"),
        value: own,
        maxLength: HUBP_NAME_MAX,
      },
    ],
    submit: t("hubp.create"),
  };
  const unlinkBtn = {
    label: t("hubp.unlink"),
    action: `${row.id}|unlink`,
  };
  if (linked) {
    const hub = linked.name || linked.slug;
    return [
      {
        ...head,
        help: lines(
          row.description,
          t("hubp.linkedWhen"),
          t("hubp.byId"),
          t("hubp.unlinkDoes", { project: ws, hub }),
        ),
        status: t("hubp.does", { project: ws, hub }),
        buttons: [unlinkBtn],
      },
      pick(t("hubp.switchL"), others ? t("hubp.moreNote") : t("hubp.noOther")),
      ...tail,
    ];
  }
  const ask = b.create && typeof b.create === "object" ? b.create : null;
  if (ask && !ask.outcome) {
    const url =
      typeof ask.url === "string" && /^https?:\/\//.test(ask.url)
        ? ask.url
        : "";
    return [
      {
        ...head,
        help: lines(
          row.description,
          b.owner === true
            ? t("hubp.youAllow", { project: ws })
            : b.company
              ? t("hubp.ownerMust", { company: b.company, project: ws })
              : t("hubp.ownerMustAny", { project: ws }),
        ),
        status: t("hubp.asked", { name: ask.name, project: ws }),
        buttons:
          b.owner === true && url
            ? [{ label: t("hubp.allowBtn"), href: url, external: true }]
            : [],
        refresh: { every: HUBP_POLL_MS / 1000 },
      },
      ...tail,
    ];
  }
  const ended =
    ask?.outcome === "declined" || ask?.outcome === "superseded"
      ? t(ask.outcome === "declined" ? "hubp.declined" : "hubp.ended", {
          name: ask.name,
        })
      : "";
  const away =
    b.elsewhere && typeof b.elsewhere === "object" ? b.elsewhere : null;
  if (away)
    return [
      {
        ...head,
        status: t("hubp.elsewhere", {
          project: ws,
          name: String(away.name || ""),
          host: hubHostOf(away.origin),
          company: String(away.company || ""),
          nowHost: hubHostOf(away.now?.origin),
          nowCompany: String(away.now?.company || ""),
        }),
        buttons: [unlinkBtn],
      },
      ...(groups.length ? [pick(t("hubp.linkProject", { project: ws }))] : []),
      create,
      ...tail,
    ];
  if (b.pick)
    return [
      {
        ...head,
        status: t("hubp.waiting", { project: ws }),
        buttons: [{ label: t("hubp.pickBtn"), href: HUB_PICK_HREF }],
      },
      ...tail,
    ];
  return [
    {
      ...head,
      help: lines(row.description, ended, t("hubp.scope", { project: ws })),
      status: t("hubp.notLinked", { project: ws }),
    },
    ...(groups.length ? [pick(t("hubp.linkProject", { project: ws }))] : []),
    create,
    ...tail,
  ];
}

export async function hubProjectAct(action, ctx, el, value) {
  const t = (k, v) => ctx.shell.t(k, v);
  const ws = ctx.workspace;
  if (!ws) return false;
  const url = hubpUrl(ws);
  const [, verb] = String(action).split("|");
  const save = async (hub) => {
    try {
      await hubpPut(ctx, url, hub, el);
    } catch {
      throw new Error(t("set.ui.notSaved"));
    }
    return true;
  };
  const unlink = async () => {
    const row = String(action).split("|")[0];
    if (!(await hubpUnlink(ctx, url, ws, el, () => redrawSettings(row))))
      throw new Error(t("set.ui.notSaved"));
    return true;
  };
  if (verb === "reload") return true;
  if (verb === "unlink") return unlink();
  if (verb === "pick")
    return value != null && value !== "" ? save(String(value)) : unlink();
  if (verb !== "submit") return false;
  const f = el?.closest?.("form") ?? el;
  const nm = String(f?.querySelector?.('[name="name"]')?.value ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!nm) throw new Error(t("hubp.nameEmpty"));
  if (nm.length > HUBP_NAME_MAX) throw new Error(t("hubp.nameLong"));
  await hubpCreate(ctx, url, nm).catch(() => {
    throw new Error(t("hubp.createF"));
  });
  return { said: t("hubp.createS"), redraw: true };
}

export function hubLinkAllHtml(b, t) {
  if (!b || !b.connected)
    return (
      `<div data-hubla data-hubla-state="offline">` +
      `<p class="set-note">${escR(t("hubp.offline"))} <a href="/settings#agents.hub">${escR(t("hubp.connect"))}</a></p></div>`
    );
  const rows = Array.isArray(b.projects) ? b.projects : [];
  if (!rows.length)
    return `<div data-hubla data-hubla-state="none"><p class="set-note">${escR(t("hubla.noProjects"))}</p></div>`;
  const name = (p) =>
    p.name === p.slug ? escR(p.slug) : `${escR(p.name)} (${escR(p.slug)})`;
  const unclear = rows.filter(
    (r) => !r.hub && Array.isArray(r.unclear) && r.unclear.length > 0,
  );
  const clear = rows.filter(
    (r) => !r.hub && r.suggestion && !unclear.includes(r),
  );
  const reason = (r) =>
    t(
      `ub.why.${["repos", "split", "names"].includes(r.reason) ? r.reason : "repos"}`,
    );
  const group = (r) => {
    const g = `hubla-pick-${escR(r.project)}`;
    return (
      `<fieldset class="hubla-group" data-hubla-row="${escR(r.project)}">` +
      `<legend><b>${escR(r.project)}</b></legend>` +
      `<p class="set-note">${escR(reason(r))}</p>` +
      `<p class="set-note">${escR(t("ub.waiting"))}</p>` +
      `<div role="radiogroup" aria-label="${escR(t("ub.pick", { project: r.project }))}">` +
      r.unclear
        .map((c, i) => {
          const id = `${g}-${i}`;
          return (
            `<label class="hubla-choice" for="${id}"><input type="radio" id="${id}" name="${g}" data-hubla-pick="${escR(r.project)}" data-hubla-hub="${escR(c.id)}"> ` +
            `<span><b>${name(c)}</b>${c.why ? ` · ${escR(t(c.why === "repo" ? "ub.repos" : "ub.name"))}` : ""}</span></label>`
          );
        })
        .join("") +
      `</div>` +
      `<button type="button" class="den-btn sm primary" data-hubla-link="${escR(r.project)}" disabled>${escR(t("ub.link"))}</button>` +
      `</fieldset>`
    );
  };
  const one = (r) =>
    `<li data-hubla-clear="${escR(r.project)}"><span>${escR(t("ub.clear", { project: r.project }))} <b>${name(r.suggestion)}</b></span> ` +
    `<button type="button" class="den-btn sm" data-hubla-link="${escR(r.project)}" data-hubla-hub="${escR(r.suggestion.id)}">${escR(t("ub.link"))}</button></li>`;
  return (
    `<div data-hubla data-hubla-state="${unclear.length ? "todo" : "done"}">` +
    (unclear.length
      ? `<p class="set-note">${escR(t("ub.intro"))}</p>` +
        unclear.map(group).join("")
      : `<p class="set-note">${escR(t("ub.empty"))}</p>`) +
    (clear.length
      ? `<ul class="hubla-list">${clear.map(one).join("")}</ul>`
      : "") +
    `<div class="set-note" data-hubla-result hidden></div>` +
    `<div class="rt-err" role="alert" hidden></div></div>`
  );
}

function listWords(names) {
  try {
    return new Intl.ListFormat(document.documentElement.lang || "en", {
      type: "conjunction",
    }).format(names);
  } catch {
    return names.join(", ");
  }
}

export function hubLinkResultText(result, t, join = (n) => n.join(", ")) {
  const n = (result?.linked ?? []).length;
  const failed = (result?.skipped ?? [])
    .filter((s) => s?.code !== "linked")
    .map((s) => String(s?.project ?? ""));
  if (!failed.length) return t("hubla.linked", { n });
  const names = join(failed);
  return n
    ? `${t("hubla.linked", { n })} ${t("hubla.failed", { n: failed.length, names })}`
    : t("hubla.failedAll", { names });
}

export function renderHubLinkAll(host, ctx) {
  return drawHubLinkAll(host, ctx, null);
}

let hubLinkSaid = null;
renderHubLinkAll.shell = async (ctx, row) => {
  const t = (k, v) => ctx.shell.t(k, v);
  const said = hubLinkSaid;
  hubLinkSaid = null;
  const base = {
    kind: "action",
    id: row.id,
    label: row.label,
    help: row.description,
    buttons: [],
  };
  if (ctx.shell?.configInvalid?.() === true) return base;
  let b;
  try {
    b = await ctx.shell.api("GET", "/api/hub/link-suggestions");
  } catch {
    return { ...base, status: t("hubp.failed") };
  }
  if (!b || !b.connected)
    return {
      ...base,
      status: t("hubp.offline"),
      buttons: [{ label: t("hubp.connect"), href: "/settings#agents.hub" }],
    };
  const rows = Array.isArray(b.projects) ? b.projects : [];
  if (!rows.length) return { ...base, status: t("hubla.noProjects") };
  const name = (p) => (p.name === p.slug ? p.slug : `${p.name} (${p.slug})`);
  const unclear = rows.filter(
    (r) => !r.hub && Array.isArray(r.unclear) && r.unclear.length > 0,
  );
  const clear = rows.filter(
    (r) => !r.hub && r.suggestion && !unclear.includes(r),
  );
  const reason = (r) =>
    t(
      `ub.why.${["repos", "split", "names"].includes(r.reason) ? r.reason : "repos"}`,
    );
  const status = [
    t(unclear.length ? "ub.intro" : "ub.empty"),
    said?.result && Array.isArray(said.result.linked)
      ? hubLinkResultText(said.result, t, listWords)
      : "",
    said?.error || "",
  ]
    .filter(Boolean)
    .join(" ");
  const forms = unclear.map((r) => ({
    kind: "form",
    id: `${row.id}|${r.project}`,
    action: "",
    attrs: { "data-den-act": `${row.id}|${r.project}` },
    label: r.project,
    help: `${reason(r)} ${t("ub.waiting")}`,
    rows: [
      {
        kind: "picker",
        id: `${row.id}|${r.project}|hub`,
        name: "hub",
        label: t("ub.pick", { project: r.project }),
        style: "radio",
        value: "",
        options: r.unclear.map((c) => ({
          value: String(c.id),
          label: name(c),
          ...(c.why
            ? { hint: t(c.why === "repo" ? "ub.repos" : "ub.name") }
            : {}),
        })),
      },
    ],
    submit: t("ub.link"),
  }));
  const list = clear.length
    ? [
        {
          kind: "list",
          id: `${row.id}|clear`,
          label: t("ub.link"),
          rows: clear.map((r) => ({
            title: `${t("ub.clear", { project: r.project })} ${name(r.suggestion)}`,
            as: "div",
            attrs: { "data-hubla-clear": r.project },
            actions: [
              {
                label: t("ub.link"),
                action: `${row.id}|link|${r.project}`,
                attrs: {
                  "data-hubla-link": r.project,
                  "data-hubla-hub": r.suggestion.id,
                },
              },
            ],
          })),
        },
      ]
    : [];
  return [{ ...base, status }, ...forms, ...list];
};
renderHubLinkAll.act = async (action, ctx, el) => {
  const t = (k, v) => ctx.shell.t(k, v);
  const parts = String(action).split("|");
  let project;
  let hub;
  let button = el;
  if (parts[1] === "link") {
    project = el?.dataset?.hublaLink;
    hub = el?.dataset?.hublaHub;
  } else if (parts[2] === "submit") {
    const f = el?.closest?.("form") ?? el;
    project = parts[1];
    const picked = f?.elements?.namedItem?.("hub");
    hub = String(picked?.value ?? "");
    if (!project) return false;
    if (!hub) throw new Error(t("ub.pick", { project }));
    hubLinkSaid = {
      result: await linkHubProjects(ctx, [{ project, hub }]),
    };
    return { redraw: true };
  }
  if (!project || !hub) return false;
  let error = "";
  const r = await linkHubProjects(ctx, [{ project, hub }], button, (e) => {
    error = e?.message || t("hubp.failed");
  });
  hubLinkSaid = r ? { result: r } : { error };
  return true;
};

function linkHubProjects(ctx, links, button, onFail) {
  const t = (k, v) => ctx.shell.t(k, v);
  return ctx.shell.busyAction(
    "link",
    (headers) =>
      ctx.shell.api(
        "POST",
        "/api/hub/link-suggestions",
        { links },
        { headers },
      ),
    {
      button,
      success: (r) => {
        const names = (r?.linked ?? []).map((x) => x?.hub?.name || x?.project);
        return t("busy.linkS", { n: names.length, names: listWords(names) });
      },
      onFail,
    },
  );
}

function drawHubLinkAll(host, ctx, result) {
  if (ctx.shell?.configInvalid?.() === true) {
    host.innerHTML = "";
    return Promise.resolve();
  }
  const t = (k, v) => ctx.shell.t(k, v);
  const url = "/api/hub/link-suggestions";
  return ctx.shell
    .api("GET", url)
    .then((b) => {
      host.innerHTML = hubLinkAllHtml(b, t);
      const out = host.querySelector("[data-hubla-result]");
      if (out && result && Array.isArray(result.linked)) {
        out.textContent = hubLinkResultText(result, t, listWords);
        out.hidden = false;
      }
      const picked = (project) =>
        [...host.querySelectorAll("input[data-hubla-pick]")].find(
          (r) => r.dataset.hublaPick === project && r.checked,
        )?.dataset.hublaHub;
      const links = () => [...host.querySelectorAll("[data-hubla-link]")];
      const fresh = () =>
        links().forEach(
          (b) =>
            (b.disabled = !b.dataset.hublaHub && !picked(b.dataset.hublaLink)),
        );
      host
        .querySelectorAll("input[data-hubla-pick]")
        .forEach((r) => r.addEventListener("change", fresh));
      links().forEach((btn) =>
        btn.addEventListener("click", () => {
          const project = btn.dataset.hublaLink;
          const hub = btn.dataset.hublaHub || picked(project);
          if (!hub) return;
          const links = [{ project, hub }];
          const lock = (on) => {
            host
              .querySelectorAll("button, input")
              .forEach((x) => (x.disabled = on));
            if (!on) fresh();
          };
          lock(true);
          linkHubProjects(ctx, links, btn, (e) => {
            const err = host.querySelector(".rt-err");
            if (err) {
              err.hidden = false;
              err.textContent = e?.message || t("hubp.failed");
            }
          }).then((r) => {
            if (r) drawHubLinkAll(host, ctx, r);
            else lock(false);
          });
        }),
      );
    })
    .catch((e) => {
      host.innerHTML = `<p class="set-note" data-hubla data-hubla-state="error">${escR(t("hubp.failed"))}</p>`;
    });
}

export function hubGithubHtml(b, t) {
  if (!b || !b.connected)
    return `<p class="set-note" data-hubgh data-hubgh-state="offline">${escR(t("hubgh.offline"))}</p>`;
  if (b.error)
    return `<p class="set-note" data-hubgh data-hubgh-state="error">${escR(t("hubgh.failed"))}</p>`;
  const orgs = b.orgs || [];
  if (!orgs.length)
    return `<p class="set-note" data-hubgh data-hubgh-state="none">${escR(t("hubgh.noOrgs"))}</p>`;
  return (
    `<div data-hubgh data-hubgh-state="orgs">` +
    orgs
      .map((o) => {
        if (o.access === "error") {
          const reason = typeof o.error === "string" ? o.error : "";
          return (
            `<p class="set-status" data-hubgh-org="${escR(o.org)}" data-hubgh-access="error">` +
            `<span class="rt-dot warn"></span> ${escR(reason ? t("hubgh.error", { org: o.org, reason }) : t("hubgh.errorNoReason", { org: o.org }))}` +
            ` <button type="button" class="den-btn sm" data-hubgh-retry>${escR(t("hubgh.retry"))}</button>` +
            `</p>`
          );
        }
        const what =
          o.access === "all"
            ? t("hubgh.all")
            : o.access === "some"
              ? t("hubgh.some", { n: o.covered, m: o.total })
              : t("hubgh.none");
        const give = o.access === "none" && !!o.installUrl;
        const href =
          o.access === "some"
            ? o.manageUrl || o.installUrl
            : o.access === "none"
              ? o.installUrl || o.manageUrl
              : null;
        const label = give ? t("hubgh.give") : t("hubgh.change");
        const dot = o.access === "all" ? "ok" : "warn";
        return (
          `<p class="set-status" data-hubgh-org="${escR(o.org)}" data-hubgh-access="${escR(o.access)}">` +
          `<span class="rt-dot ${dot}"></span> ${escR(t("hubgh.line", { org: o.org, what }))}` +
          (href && /^https:\/\/github\.com\//.test(href)
            ? ` <a class="den-btn sm${give ? " primary" : ""}" data-hubgh-open href="${escR(href)}" target="_blank" rel="noopener noreferrer">${escR(label)}</a>`
            : "") +
          `</p>`
        );
      })
      .join("") +
    `</div>`
  );
}

let hubBackFromInstall = (() => {
  try {
    return new URLSearchParams(location.search).get("hub") === "installed";
  } catch {
    return false;
  }
})();
let hubResync = null;

function hubSync(ctx) {
  // busy-ok: a background read-again when the page comes back into view
  hubResync ??= ctx.shell
    .api("POST", "/api/hub/sync", {})
    .catch(() => null)
    .finally(() => setTimeout(() => (hubResync = null), 2000));
  return hubResync;
}

let hubGithubAway = null;
if (
  typeof window !== "undefined" &&
  typeof window.addEventListener === "function"
)
  window.addEventListener("focus", () => {
    const away = hubGithubAway;
    hubGithubAway = null;
    const btn =
      away &&
      document.querySelector(
        `dialog.dn[open] [data-entry="${CSS.escape(away.row)}"] button`,
      );
    if (!btn) return;
    void hubSync(away.ctx);
    btn.dispatchEvent(
      new CustomEvent("dn:action", {
        bubbles: true,
        detail: { action: `${away.row}|sync`, row: away.row },
      }),
    );
  });

renderHubGithub.shell = async (ctx, row) => {
  const t = (k, v) => ctx.shell.t(k, v);
  const base = {
    kind: "action",
    id: row.id,
    label: row.label,
    help: row.description,
    buttons: [],
  };
  if (ctx.shell?.configInvalid?.() === true) return base;
  if (hubBackFromInstall || hubResync) {
    hubBackFromInstall = false;
    await hubSync(ctx);
  }
  let b;
  try {
    b = await ctx.shell.api("GET", "/api/hub/github");
  } catch {
    return { ...base, status: t("hubgh.failed") };
  }
  if (!b || !b.connected) return { ...base, status: t("hubgh.offline") };
  if (b.error) return { ...base, status: t("hubgh.failed") };
  const orgs = b.orgs || [];
  if (!orgs.length) return { ...base, status: t("hubgh.noOrgs") };
  const dot = (d) => `<span class="rt-dot ${d}"></span>`;
  return {
    kind: "list",
    id: row.id,
    label: row.label,
    help: row.description,
    rows: orgs.map((o) => {
      const attrs = { "data-hubgh-org": o.org, "data-hubgh-access": o.access };
      if (o.access === "error") {
        const reason = typeof o.error === "string" ? o.error : "";
        return {
          title: reason
            ? t("hubgh.error", { org: o.org, reason })
            : t("hubgh.errorNoReason", { org: o.org }),
          kind: dot("warn"),
          as: "div",
          attrs,
          actions: [
            { label: t("hubgh.retry"), action: `${row.id}|retry|${o.org}` },
          ],
        };
      }
      const what =
        o.access === "all"
          ? t("hubgh.all")
          : o.access === "some"
            ? t("hubgh.some", { n: o.covered, m: o.total })
            : t("hubgh.none");
      const give = o.access === "none" && !!o.installUrl;
      const href =
        o.access === "some"
          ? o.manageUrl || o.installUrl
          : o.access === "none"
            ? o.installUrl || o.manageUrl
            : null;
      return {
        title: t("hubgh.line", { org: o.org, what }),
        kind: dot(o.access === "all" ? "ok" : "warn"),
        as: "div",
        attrs,
        actions:
          href && /^https:\/\/github\.com\//.test(href)
            ? [
                {
                  label: give ? t("hubgh.give") : t("hubgh.change"),
                  primary: give,
                  action: `${row.id}|open|${o.org}`,
                  attrs: { "data-hubgh-open": href },
                },
              ]
            : [],
      };
    }),
  };
};
renderHubGithub.act = async (action, ctx, btn) => {
  const [row, verb] = String(action).split("|");
  if (verb === "open") {
    const href = btn?.dataset?.hubghOpen || "";
    if (!/^https:\/\/github\.com\//.test(href)) return false;
    hubGithubAway = { row, ctx };
    window.open(href, "_blank", "noopener,noreferrer");
    return false;
  }
  if (verb === "sync") await hubResync;
  return verb === "retry" || verb === "sync";
};

export function renderHubGithub(host, ctx) {
  if (ctx.shell?.configInvalid?.() === true) {
    host.innerHTML = "";
    return Promise.resolve();
  }
  const t = (k, v) => ctx.shell.t(k, v);
  const draw = () =>
    ctx.shell
      .api("GET", "/api/hub/github")
      .then((b) => {
        host.innerHTML = hubGithubHtml(b, t);
        host.querySelectorAll("[data-hubgh-open]").forEach((a) =>
          a.addEventListener("click", () => {
            host.dataset.hubghAway = "1";
          }),
        );
        host.querySelectorAll("[data-hubgh-retry]").forEach((btn) =>
          btn.addEventListener("click", () => {
            btn.disabled = true;
            draw();
          }),
        );
      })
      .catch((e) => {
        host.innerHTML = `<p class="set-note" data-hubgh data-hubgh-state="error">${escR(t("hubgh.failed"))}</p>`;
      });
  const resync = () => hubSync(ctx).then(draw);
  if (!host.dataset.hubghWired) {
    host.dataset.hubghWired = "1";
    window.addEventListener("focus", () => {
      if (host.isConnected && host.dataset.hubghAway === "1") {
        host.dataset.hubghAway = "";
        resync();
      }
    });
  }
  if (hubBackFromInstall || hubResync) {
    hubBackFromInstall = false;
    return resync();
  }
  return draw();
}

export function renderHub(host, ctx) {
  return drawHub(host, ctx, takeHubFlash(), null);
}

export function drawHub(host, ctx, back, flash) {
  if (ctx.shell?.configInvalid?.() === true) {
    host.innerHTML = "";
    return Promise.resolve();
  }
  return ctx.shell
    .api("GET", back ? "/api/hub?rail=1" : "/api/hub")
    .then((b) => {
      let f = flash;
      if (!f && b && b.connect) f = b.connect;
      else if (!f && back && HUB_FLASH[back])
        f = { ok: HUB_FLASH[back][0], message: HUB_FLASH[back][1] };
      host.innerHTML = hubHtml(b, f, (k, v) => ctx.shell.t(k, v));
      if (b && b.connectNext) host.dataset.hubConnectNext = b.connectNext;
      wireHub(host, ctx);
      if (
        b &&
        b.configured &&
        (b.state || (b.connected ? "connected" : "")) === "connected"
      ) {
        const rv = document.createElement("div");
        rv.dataset.hubReviewHost = "";
        host.querySelector(".rt-err")?.after(rv);
        void drawHubReview(rv, ctx, {
          sel: {},
          open: null,
          picked: "",
          company: b.team || "",
          owner: b.role ? b.role === "owner" : null,
          host: b.url ? hostOf(b.url) : "",
          role: b.role || "",
          login: b.login || "",
          result: null,
        });
      }
      return offerRestart(host, ctx, Boolean(f || back));
    })
    .catch(() => {
      host.innerHTML = "";
    });
}

const HUB_WAIT_MS = 10 * 60_000;
let hubFlow = null;
let hubSaid = null;
let hubNext = null;
let hubAddrOpen = false;

const hubStateOf = (b) =>
  b?.configured
    ? b.state || (b.connected ? "connected" : "no_token")
    : "no_token";
const hubMark = (b) =>
  [hubStateOf(b), b?.url ?? "", b?.team ?? "", b?.login ?? ""].join("|");
const lines = (xs) => xs.filter(Boolean).join(" ");

function hubUrlField(row, b, t) {
  return {
    kind: "text",
    id: `${row.id}|url`,
    name: "url",
    type: "url",
    label: t("set.ui.hub.address"),
    placeholder: "https://hub.example.com",
    value: b.url || b.defaultUrl || "",
  };
}

function hubAddrForm(row, b, t) {
  return {
    kind: "form",
    id: `${row.id}|addr`,
    action: "",
    attrs: { "data-den-act": `${row.id}|addr` },
    help: t("set.ui.hub.saveNote"),
    rows: [hubUrlField(row, b, t)],
    submit: t("set.ui.hub.save"),
    ...(b.url
      ? { aside: { label: t("set.ui.hub.clear"), action: `${row.id}|clear` } }
      : {}),
  };
}

function hubEditions(e, t) {
  if (!e) return { text: [], buttons: [] };
  const note = (n) => (n ? ` ${n}` : "");
  const text = [
    e.teamsHost
      ? `Den Hub for Teams: ${t("set.ui.hub.teams", { host: e.teamsHost })}${note(e.teamsNote)}`
      : "",
    e.enterpriseDomain
      ? `Den Hub for Enterprise: ${t("set.ui.hub.ent", { domain: e.enterpriseDomain })}${note(e.enterpriseNote)}`
      : "",
  ].filter(Boolean);
  const buttons =
    text.length && /^https:\/\//.test(e.talkUrl || "")
      ? [
          {
            label: `${t("set.ui.hub.talk")} ↗`,
            href: e.talkUrl,
            attrs: { target: "_blank", rel: "noopener" },
          },
        ]
      : [];
  return { text, buttons };
}

function hubSaidParts(row, said, t) {
  const text = [
    said?.shared !== undefined && !said.inForm ? t("hub.sf.shared") : "",
    said?.allow ? t("hub.sf.allow") : "",
    said?.error || "",
  ];
  const buttons = [
    ...(said?.force
      ? [
          {
            label: L("set.ui.hub.force", "Remove it here anyway"),
            action: `${row.id}|force`,
            danger: true,
          },
        ]
      : []),
    ...(said?.shared !== undefined
      ? [
          {
            label: t("hub.sf.offer"),
            action: `${row.id}|own|${said.shared}`,
          },
        ]
      : []),
  ];
  return { text, buttons };
}

const HUB_DOCS = "https://github.com/Monster-Orange/den/blob/main/docs/hub.md";

renderHub.shell = async (ctx, row) => {
  const t = (k, v) => ctx.shell.t(k, v);
  const base = {
    kind: "action",
    id: row.id,
    label: row.label,
    help: row.description,
    buttons: [],
  };
  if (ctx.shell?.configInvalid?.() === true) return base;
  const back = (renderHub.back = takeHubFlash());
  let b;
  try {
    b = await ctx.shell.api("GET", back ? "/api/hub?rail=1" : "/api/hub");
  } catch {
    return { ...base, status: t("set.ui.rowFailed") };
  }
  b = renderHub.state = b || { configured: false };
  if (b.connectNext) hubNext = b.connectNext;
  const said = hubSaid;
  hubSaid = null;
  let flash = said?.flash ?? null;
  if (!flash && b.connect) flash = b.connect;
  else if (!flash && back && HUB_FLASH[back])
    flash = { ok: HUB_FLASH[back][0], message: HUB_FLASH[back][1] };
  if (hubFlow) {
    const over = Date.now() - hubFlow.at > HUB_WAIT_MS;
    const moved = hubMark(b) !== hubFlow.mark;
    if (!flash && !over && !moved)
      return {
        ...base,
        status: L(
          "set.ui.hub.waiting",
          "Waiting for you to approve this install in Hub…",
        ),
        refresh: { every: 2 },
        buttons: [
          {
            label: t("ag.grp.openHub"),
            href: hubFlow.url,
            primary: true,
            attrs: { target: "_blank", rel: "noopener noreferrer" },
          },
          { label: t("set.ui.cancel"), action: `${row.id}|cancel` },
        ],
      };
    hubFlow = null;
    if (!flash && over) flash = { ok: false, message: HUB_FLASH.expired[1] };
    else if (!flash && hubStateOf(b) === "connected")
      flash = { ok: true, words: b.team ? { team: b.team } : {} };
  }
  const flashText = flash
    ? flash.words
      ? hubConnectWords(flash.words, t).join(" ")
      : flash.message
    : "";
  const extra = hubSaidParts(row, said, t);
  const state = hubStateOf(b);
  if (state === "bad_config")
    return [
      {
        ...base,
        status: lines([
          flashText,
          b.problem || t("set.ui.hub.badConfig"),
          ...extra.text,
        ]),
        buttons: extra.buttons,
      },
      hubAddrForm(row, b, t),
    ];
  if (state === "no_token") {
    const eds = hubEditions(b.editions, t);
    const next = hubNext
      ? [
          {
            label: t("set.ui.hub.connect"),
            action: `${row.id}|connect`,
            primary: true,
          },
        ]
      : [];
    return [
      {
        ...base,
        status: lines([
          flashText,
          ...extra.text,
          t("set.ui.hub.notConnectedLine"),
          ...eds.text,
          b.problem && b.url && !/^not connected yet/.test(b.problem)
            ? b.problem
            : "",
        ]),
        buttons: [
          ...next,
          ...extra.buttons,
          ...eds.buttons,
          {
            label: `${t("set.ui.hub.docs")} ↗`,
            href: HUB_DOCS,
            attrs: { target: "_blank", rel: "noopener" },
          },
          ...(b.url
            ? [{ label: t("set.ui.hub.clear"), action: `${row.id}|clear` }]
            : []),
        ],
      },
      {
        kind: "form",
        id: `${row.id}|connect`,
        action: "",
        attrs: { "data-den-act": row.id },
        rows: [hubUrlField(row, b, t)],
        submit: t("set.ui.hub.connect"),
        cancel: { label: t("set.ui.hub.save"), action: `${row.id}|save` },
      },
    ];
  }
  const word = {
    connected: "set.ui.hub.connected",
    rejected: "set.ui.hub.rejected",
    forbidden: "set.ui.hub.forbidden",
    unreachable: "set.ui.hub.unreachable",
  }[state];
  const host = hubHostOf(b.url);
  const first = state === "connected" && !!b.team;
  const who = [
    b.role === "owner" || b.role === "member"
      ? t("hubrv.youAre", { role: t(`hubrv.role.${b.role}`) })
      : "",
    b.login ? t("hubrv.signedAs", { login: b.login }) : "",
  ].filter(Boolean);
  const just =
    first && flash?.ok
      ? lines([
          t("hub.justConnected", { company: b.team, host }),
          flash.words ? hubConnectWords(flash.words, t, false).join(" ") : "",
        ])
      : flashText;
  const sw =
    b.switching && typeof b.switching.to === "string"
      ? t("hub.switching", { to: b.switching.to, from: b.url || "" })
      : b.switchEnded && typeof b.switchEnded.to === "string"
        ? t("hub.switchEnded", { to: b.switchEnded.to, from: b.url || "" })
        : "";
  const why =
    state === "rejected"
      ? t("set.ui.hub.whyRejected")
      : state === "forbidden"
        ? t("set.ui.hub.whyForbidden")
        : state === "unreachable"
          ? b.problem || t("set.ui.hub.noAnswer")
          : b.legacy
            ? t("hub.legacy")
            : "";
  const about = first
    ? [`${b.team} · ${[host, ...who].filter(Boolean).join(" · ")}`]
    : [
        `Hub: ${b.url || ""}`,
        b.team ? `${t("set.ui.hub.company")}: ${b.team}` : "",
        b.role ? `${t("set.ui.hub.role")}: ${b.role}` : "",
        b.login ? `${t("set.ui.hub.signedInAs")}: ${b.login}` : "",
      ];
  const status = lines([
    just,
    sw,
    `${t("set.ui.hub.status")}: ${t(word || "set.ui.hub.notConnected")}.`,
    ...about,
    b.label ? `${t("set.ui.hub.thisInstall")}: ${b.label}` : "",
    why,
    b.denUrl?.url
      ? t("set.ui.hub.denUrlRefused", {
          url: b.denUrl.url,
          why: b.denUrl.error || String(b.denUrl.status || ""),
        })
      : "",
    ...extra.text,
  ]);
  const buttons = [
    ...(sw && b.switching
      ? [
          {
            label: t("hub.switchSignin"),
            action: `${row.id}|signin`,
            primary: true,
          },
        ]
      : []),
    ...(state === "rejected" || b.legacy
      ? [
          {
            label: t("hub.reconnect"),
            action: `${row.id}|connect`,
            primary: true,
          },
        ]
      : state === "connected"
        ? [{ label: t("hubrv.switch"), action: `${row.id}|switch` }]
        : []),
    ...(b.teamUrl && /^https?:\/\//i.test(b.teamUrl) && b.team
      ? [{ label: b.team, href: b.teamUrl }]
      : []),
    ...(first
      ? [{ label: t("hub.addressMore"), action: `${row.id}|address` }]
      : []),
    {
      label: t("set.ui.hub.disconnect"),
      action: `${row.id}|disconnect`,
      danger: true,
      confirm: {
        title: t("set.ui.hub.disconnect"),
        body: t("set.ui.hub.disconnectWarn"),
        okLabel: t("set.ui.hub.disconnect"),
        danger: true,
      },
    },
    ...extra.buttons,
  ];
  const on = b.allowTools !== false;
  return [
    { ...base, status, buttons },
    ...(!first || hubAddrOpen ? [hubAddrForm(row, b, t)] : []),
    {
      kind: "toggle",
      instant: true,
      id: `${row.id}|tools`,
      label: t("set.ui.hub.tools"),
      help: t(on ? "set.ui.hub.toolsOn" : "set.ui.hub.toolsOff"),
      checked: on,
    },
  ];
};

const formOf = (el) => el?.closest?.("form") ?? el;
const typedUrl = (el) =>
  String(formOf(el)?.querySelector?.('[name="url"]')?.value ?? "")
    .trim()
    .replace(/\/+$/, "");

async function hubConnectFlow(ctx, body, button, inForm = false) {
  const t = (k, v) => ctx.shell.t(k, v);
  let mark = "";
  try {
    mark = hubMark(await ctx.shell.api("GET", "/api/hub?rail=1"));
  } catch {
    mark = "";
  }
  let r;
  try {
    r = await ctx.shell.busyAction(
      "connect",
      (headers) => ctx.shell.api("POST", "/api/hub/connect", body, { headers }),
      {
        button,
        skipDone: () => true,
        onFail: (e) => {
          hubSaid =
            e?.code === "state_folder_shared"
              ? { shared: e.data?.hub ?? "", inForm }
              : inForm
                ? hubSaid
                : { error: e?.message || t("busy.connF") };
        },
      },
    );
  } catch (e) {
    if (inForm && e?.code !== "state_folder_shared")
      throw new Error(e?.message || t("busy.connF"));
    return inForm ? { said: t("hub.sf.shared"), redraw: true } : true;
  }
  if (!r?.location) return true;
  hubFlow = { url: r.location, at: Date.now(), mark };
  globalThis.window?.open?.(r.location, "_blank", "noopener,noreferrer");
  return true;
}

async function hubDisconnect(ctx, force, button) {
  const t = (k, v) => ctx.shell.t(k, v);
  try {
    const r = await ctx.shell.busyAction(
      "save",
      (headers) =>
        ctx.shell.api(
          "POST",
          "/api/hub/disconnect",
          force ? { force: true } : {},
          { headers },
        ),
      {
        button,
        inlineError: true,
        quietFail: true,
        success: (x) => x?.message || t("busy.saveS"),
      },
    );
    hubSaid = { flash: { ok: true, message: r?.message || "" } };
  } catch (e) {
    hubSaid = {
      error: e?.message || L("set.ui.hub.notDisconnected", "Not disconnected"),
      force: !force,
    };
  }
  return true;
}

async function hubSaveUrl(ctx, url, button, inForm = false) {
  const t = (k, v) => ctx.shell.t(k, v);
  if (url !== null) {
    if (!url) {
      if (inForm) throw new Error(t("addr.empty"));
      return false;
    }
    const p = hubAddressProblem(url);
    if (p && inForm) throw new Error(p);
    if (p) {
      hubSaid = { error: p };
      return true;
    }
  }
  try {
    const r = await ctx.shell.busyAction(
      "save",
      async (headers) => {
        const cur = await ctx.shell
          .api("GET", "/api/hub?rail=1")
          .catch(() => null);
        const st = hubStateOf(cur);
        const was = String(cur?.url ?? "").replace(/\/+$/, "");
        if (st !== "no_token" && st !== "bad_config" && url !== was)
          await ctx.shell
            .api("POST", "/api/hub/disconnect", {}, { headers })
            .catch(() =>
              ctx.shell.api(
                "POST",
                "/api/hub/disconnect",
                { force: true },
                { headers },
              ),
            )
            .catch(() => undefined);
        return ctx.shell.api(
          "POST",
          "/api/settings",
          { hub_url: url },
          { headers },
        );
      },
      { button },
    );
    if (!r) return true;
    await restartDen({ from: "settings" });
    hubAddrOpen = false;
    hubSaid = {
      flash: {
        ok: true,
        message: url ? t("set.ui.hub.saved") : t("set.ui.hub.cleared"),
      },
    };
  } catch (e) {
    if (inForm) throw new Error(e?.message || "");
    hubSaid = { error: e?.message || t("busy.saveF") };
  }
  return true;
}

renderHub.act = async (action, ctx, el, value) => {
  const t = (k, v) => ctx.shell.t(k, v);
  const [, verb, item] = String(action).split("|");
  const button =
    formOf(el)?.querySelector?.('button[type="submit"]') ?? el ?? undefined;
  if (verb === "submit")
    return hubConnectFlow(ctx, { url: typedUrl(el) }, button, true);
  if (verb === "connect") {
    const next = hubNext;
    hubNext = null;
    return hubConnectFlow(ctx, next ? { url: next } : {}, el);
  }
  if (verb === "switch") return hubConnectFlow(ctx, {}, el);
  if (verb === "signin") return hubConnectFlow(ctx, { switch: true }, el);
  if (verb === "cancel") {
    hubFlow = null;
    return true;
  }
  if (verb === "address") {
    hubAddrOpen = !hubAddrOpen;
    return true;
  }
  if (verb === "disconnect") return hubDisconnect(ctx, false, el);
  if (verb === "force") return hubDisconnect(ctx, true, el);
  if (verb === "addr" && item === "submit")
    return hubSaveUrl(ctx, typedUrl(el), button, true);
  if (verb === "save") return hubSaveUrl(ctx, typedUrl(el), button);
  if (verb === "clear") return hubSaveUrl(ctx, null, el);
  if (verb === "tools") {
    await ctx.shell.busyAction(
      "save",
      (headers) =>
        ctx.shell.api(
          "POST",
          "/api/settings",
          { hub_allow_tools: value === true },
          { headers },
        ),
      { button: el },
    );
    return true;
  }
  if (verb === "own") {
    const hub = item || "";
    try {
      const r = await ctx.shell.busyAction(
        "ask-allow",
        (headers) =>
          ctx.shell.api(
            "POST",
            "/api/approvals",
            { action: "state_folder_own", args: hub ? { hub } : {} },
            { headers },
          ),
        { button: el },
      );
      hubSaid = r ? { allow: true } : null;
      if (r)
        globalThis.window?.dispatchEvent?.(
          new CustomEvent("den:approvals-poll"),
        );
    } catch (e) {
      hubSaid = { error: e?.message || t("busy.connF") };
    }
    return true;
  }
  return false;
};

function wireHub(host, ctx) {
  const err = (msg, retry) => {
    const e = host.querySelector(".rt-err");
    if (!e) return;
    e.hidden = !msg;
    e.textContent = msg || "";
    if (retry) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "den-btn sm";
      btn.dataset.hubAction = "force";
      btn.textContent = "Remove it here anyway";
      btn.addEventListener("click", () => disconnect(true, btn));
      e.append(" ", btn);
    }
  };
  const busy = (on) =>
    host.querySelectorAll("button, input").forEach((x) => (x.disabled = on));
  const offerOwnFolder = (hub) => {
    const t = (k, v) => ctx.shell.t(k, v);
    err(t("hub.sf.shared"));
    const e = host.querySelector(".rt-err");
    if (!e) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "den-btn sm";
    btn.dataset.hubAction = "own-folder";
    btn.textContent = t("hub.sf.offer");
    btn.addEventListener("click", () =>
      ctx.shell
        .busyAction(
          "ask-allow",
          (headers) =>
            ctx.shell.api(
              "POST",
              "/api/approvals",
              { action: "state_folder_own", args: hub ? { hub } : {} },
              { headers },
            ),
          { button: btn, onFail: (x) => err(x?.message || t("busy.connF")) },
        )
        .then((b) => {
          if (!b) return;
          err(t("hub.sf.allow"));
          window.dispatchEvent(new CustomEvent("den:approvals-poll"));
        }),
    );
    e.append(" ", btn);
  };
  const connect = (button, next) => {
    const typed = host.querySelector("#hub-url");
    busy(true);
    err("");
    const t = (k, v) => ctx.shell.t(k, v);
    const body = next
      ? { url: next }
      : button?.dataset.hubSwitchSignin !== undefined
        ? { switch: true }
        : typed
          ? { url: typed.value }
          : {};
    ctx.shell
      .busyAction(
        "connect",
        (headers) =>
          ctx.shell.api("POST", "/api/hub/connect", body, { headers }),
        {
          button:
            button || host.querySelector('button[data-hub-action="connect"]'),
          onDone: (r) => location.assign(r.location),
          onFail: (e) =>
            e?.code === "state_folder_shared"
              ? offerOwnFolder(e.data?.hub)
              : err(e?.message || t("busy.connF")),
        },
      )
      .then((r) => {
        if (!r) busy(false);
      });
  };
  const disconnect = (force, btn) => {
    busy(true);
    err("");
    const release = window.denShell?.holdDots?.(btn) ?? (async () => {});
    ctx.shell
      .api("POST", "/api/hub/disconnect", force ? { force: true } : {})
      .finally(release)
      .then((r) => drawHub(host, ctx, null, { ok: true, message: r.message }))
      .catch((e) => {
        busy(false);
        if (btn && force) btn.remove();
        err(e?.message || "Not disconnected", !force);
      });
  };
  const form = host.querySelector("[data-hub-connect]");
  if (form)
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      connect();
    });
  wireHubAddress(host, ctx, err, busy);
  const next = host.dataset.hubConnectNext;
  if (next) {
    delete host.dataset.hubConnectNext;
    connect(undefined, next);
  }
  const addrBtn = host.querySelector('[data-hub-action="address"]');
  const addrWrap = host.querySelector("[data-hub-addr-wrap]");
  addrBtn?.addEventListener("click", () => {
    if (!addrWrap) return;
    addrWrap.hidden = !addrWrap.hidden;
    addrBtn.setAttribute("aria-expanded", String(!addrWrap.hidden));
    if (!addrWrap.hidden) addrWrap.querySelector("#hub-addr")?.focus();
  });
  host
    .querySelectorAll(
      'button[data-hub-action="connect"], button[data-hub-action="switch"]',
    )
    .forEach(
      (x) =>
        x.type === "button" && x.addEventListener("click", () => connect(x)),
    );
  const acts = host.querySelector(".hub-acts");
  const ask = host.querySelector("[data-hub-confirm]");
  const asking = (on) => {
    if (!acts || !ask) return;
    acts.hidden = on;
    ask.hidden = !on;
    host
      .querySelector(
        on
          ? '[data-hub-action="disconnect-no"]'
          : '[data-hub-action="disconnect"]',
      )
      ?.focus();
  };
  host
    .querySelector('[data-hub-action="disconnect"]')
    ?.addEventListener("click", () => asking(true));
  host
    .querySelector('[data-hub-action="disconnect-no"]')
    ?.addEventListener("click", () => asking(false));
  ask?.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") {
      ev.preventDefault();
      asking(false);
    }
  });
  host
    .querySelector('[data-hub-action="disconnect-yes"]')
    ?.addEventListener("click", (e) => {
      const yes = e.currentTarget;
      if (ask) ask.hidden = true;
      if (acts) acts.hidden = false;
      disconnect(false, yes);
    });
  const box = host.querySelector("#hub-allow-tools");
  if (box)
    box.addEventListener("change", () => {
      box.disabled = true;
      // busy-ok: a checkbox that saves on change; it is off until the answer
      ctx.shell
        .api("POST", "/api/settings", { hub_allow_tools: box.checked })
        .then(() => drawHub(host, ctx, null, null))
        .catch(() => {
          box.checked = !box.checked;
          box.disabled = false;
        });
    });
}

export function hubReviewAsks(rows, sel) {
  const out = [];
  for (const r of rows || []) {
    const c = sel?.[r.project];
    if (c && c.hub && c.hub !== r.linked?.id)
      out.push({ project: r.project, hub: c.hub });
    else if (c && c.create && !r.linked)
      out.push({ project: r.project, create: c.create });
    else if (!c && r.proposal?.kind === "link")
      out.push({ project: r.project, hub: r.proposal.hub.id });
    else if (!c && r.proposal?.kind === "create")
      out.push({ project: r.project, create: r.proposal.name });
  }
  return out;
}

export const hostOf = (u) => String(u || "").replace(/^https?:\/\//, "");

function reviewWhy(r, c, projects, t) {
  if (c?.hub) {
    const s = (r.proposal?.choices || []).find((x) => x.id === c.hub);
    if (r.proposal?.kind === "link" && r.proposal.hub.id === c.hub)
      return [t(`hubrv.why.${r.proposal.why}`), ""];
    return [s?.why ? t(`hubrv.why.${s.why}`) : t("hubrv.why.picked"), ""];
  }
  if (c?.create) return [t("hubrv.why.new"), "new"];
  if (r.waiting) return [t("hubrv.waiting"), "warn"];
  if (r.linked)
    return [
      r.linked.why ? t(`hubrv.why.${r.linked.why}`) : t("hubrv.why.linked"),
      "",
    ];
  if (r.proposal?.kind === "link") {
    const why = t(`hubrv.why.${r.proposal.why}`);
    const away = r.elsewhere || r.was;
    return away
      ? [
          t(away.company ? "hubrv.wasCo" : "hubrv.was", {
            name: away.name,
            host: hostOf(away.origin),
            company: away.company || "",
            why,
          }),
          "warn",
        ]
      : [why, ""];
  }
  if (r.proposal?.kind === "create") return [t("hubrv.why.new"), "new"];
  if (r.proposal?.kind === "pick") return [t("hubrv.why.pick"), "warn"];
  if (!projects) return [t("hubrv.offlineRow"), "warn"];
  return ["", ""];
}

function reviewTarget(r, c, projects, t) {
  const named = (id) =>
    (projects || []).find((p) => p.id === id)?.name ||
    (r.proposal?.choices || []).find((p) => p.id === id)?.name ||
    id;
  if (c?.hub) return escR(named(c.hub));
  if (c?.create) return escR(t("hubrv.create", { name: c.create }));
  if (r.waiting) return escR(r.waiting.name);
  if (r.linked) return escR(r.linked.name);
  if (r.proposal?.kind === "link") return escR(r.proposal.hub.name);
  if (r.proposal?.kind === "create")
    return escR(t("hubrv.create", { name: r.proposal.name }));
  return "—";
}

export function hubPickerHtml(o, t) {
  const sugg = (o.suggestions || []).filter((s) => s && s.id);
  const sIds = new Set(sugg.map((s) => s.id));
  const rest = (o.projects || []).filter((p) => p && !sIds.has(p.id));
  const list = [...sugg.map((s) => ({ ...s, top: true })), ...rest];
  const picked = list.find((p) => p.id === o.pickedId) || null;
  const rows = list
    .map(
      (p) =>
        `<button type="button" class="hub-pick-row${p.id === o.pickedId ? " sel" : ""}" role="option" aria-selected="${p.id === o.pickedId}" data-hub-pick-id="${escR(p.id)}" data-hub-pick-text="${escR(`${p.name} ${p.slug}`.toLowerCase())}">` +
        `<b>${escR(p.name)}</b>${p.top ? ` <span class="hub-pick-tag">${escR(t("hubrv.suggested"))}</span>` : ""}` +
        (p.why ? `<small>${escR(t(`hubrv.why.${p.why}`))}</small>` : "") +
        `</button>`,
    )
    .join("");
  return (
    `<div class="hub-pick" data-hub-pick="${escR(o.project)}">` +
    `<h4>${escR(t("hubrv.choose", { project: o.project }))}</h4>` +
    (list.length
      ? `<input type="search" class="hub-pick-q" data-hub-pick-q aria-label="${escR(t("hubrv.search", { n: list.length }))}" placeholder="${escR(t("hubrv.search", { n: list.length }))}">` +
        `<div class="hub-pick-list" role="listbox" aria-label="${escR(t("hubrv.choose", { project: o.project }))}">${rows}</div>` +
        `<p class="set-note" data-hub-pick-none hidden>${escR(t("hubrv.noMatch"))}</p>`
      : `<p class="set-note" data-hub-pick-empty>${escR(t("hubrv.noProjects"))}</p>`) +
    `<div class="hub-pick-acts">` +
    (picked
      ? `<button type="button" class="den-btn sm primary" data-hub-pick-use>${escR(t("hubrv.use", { name: picked.name }))}</button> `
      : "") +
    (o.createName
      ? `<button type="button" class="den-btn sm" data-hub-pick-create>${escR(t("hubrv.createInstead", { name: o.createName }))}</button> `
      : "") +
    `<button type="button" class="den-btn sm" data-hub-pick-cancel>${escR(t("hubrv.cancel"))}</button>` +
    `</div></div>`
  );
}

export function hubReviewHtml(v, t) {
  const d = v.data || {};
  const rows = Array.isArray(d.rows) ? d.rows : [];
  if (!rows.length) return "";
  const sel = v.sel || {};
  const company = v.company || "";
  const asks = hubReviewAsks(rows, sel);
  const todo = rows.some((r) => r.proposal || sel[r.project]);
  const creates = asks.filter((a) => a.create).length;
  const offline = d.connected === false;
  const allClear =
    !offline &&
    rows.every((r) => {
      const c = sel[r.project];
      if (c) return !c.create;
      return r.linked || r.waiting || r.proposal?.kind === "link";
    });
  const sub = [
    v.host || "",
    v.role === "owner" || v.role === "member"
      ? t("hubrv.youAre", { role: t(`hubrv.role.${v.role}`) })
      : "",
    v.login ? t("hubrv.signedAs", { login: v.login }) : "",
  ].filter(Boolean);
  const head =
    `<h3 class="hub-rv-h">${escR(company ? t("hubrv.title", { company }) : t("hubrv.titleNo"))}</h3>` +
    (sub.length
      ? `<p class="set-note hub-rv-sub" data-hub-rv-sub>${escR(sub.join(" · "))}</p>`
      : "") +
    (offline
      ? `<p class="set-note set-warn" data-hub-rv-offline>${escR(t("hubrv.offline"))}</p>`
      : allClear
        ? `<p class="set-note ok" data-hub-rv-all>${escR(t("hubrv.allMatch", { n: rows.length }))}</p>`
        : "");
  const body = rows
    .map((r) => {
      const c = sel[r.project];
      const [why, cls] = reviewWhy(r, c, d.projects, t);
      const open = v.open === r.project;
      const shown =
        r.name && r.name !== r.project
          ? `${escR(r.name)} <span class="den-mono hub-rv-key">${escR(r.project)}</span>`
          : escR(r.project);
      const canChange = d.connected !== false && !r.waiting;
      return (
        `<div class="hub-rv-row${c ? " chg" : ""}" data-hub-rv-row="${escR(r.project)}" data-hub-rv-kind="${escR(c ? (c.create ? "create" : "link") : r.linked ? "linked" : r.waiting ? "waiting" : r.proposal?.kind || "none")}">` +
        `<div class="hub-rv-pj">${shown}</div>` +
        (open
          ? `<div class="hub-rv-pp">${hubPickerHtml(
              {
                project: r.project,
                suggestions:
                  r.proposal?.kind === "pick"
                    ? r.proposal.choices
                    : r.proposal?.kind === "link"
                      ? [{ ...r.proposal.hub, why: r.proposal.why }]
                      : [],
                projects: d.projects,
                pickedId: v.picked,
                createName: r.linked ? "" : r.name || r.project,
              },
              t,
            )}</div>`
          : `<div class="hub-rv-pp"><span>${reviewTarget(r, c, d.projects, t)}</span>` +
            (why ? `<span class="hub-rv-why ${cls}">${escR(why)}</span>` : "") +
            (r.waiting?.url && /^https?:\/\//.test(r.waiting.url)
              ? `<a class="den-btn sm" href="${escR(r.waiting.url)}" target="_blank" rel="noopener">${escR(t("hubrv.openPlan"))}</a>`
              : "") +
            `</div>` +
            (canChange
              ? `<button type="button" class="den-btn sm" data-hub-rv-change="${escR(r.project)}">${escR(t("hubrv.change"))}</button>`
              : offline
                ? `<button type="button" class="den-btn sm" data-hub-rv-retry="${escR(r.project)}">${escR(t("hubrv.retry"))}</button>`
                : "")) +
        `</div>`
      );
    })
    .join("");
  const bar =
    !offline && !todo
      ? ""
      : `<div class="hub-rv-bar">` +
        `<button type="button" class="den-btn primary" data-hub-rv-apply${asks.length && !offline ? "" : " disabled"}>${escR(t("hubrv.apply"))}</button>` +
        `<span class="set-note">${escR(t("hubrv.applyNote"))}</span></div>` +
        (creates && v.owner === false
          ? `<p class="set-note set-warn" data-hub-rv-member>${escR(t("hubrv.member", { n: creates }))}</p>`
          : "");
  return (
    `<div class="hub-rv" data-hub-review>` +
    head +
    (v.result ? hubReviewResultHtml(v.result, company, t) : "") +
    `<div class="hub-rv-rows">${body}</div>` +
    bar +
    `<div class="rt-err" role="alert" hidden></div>` +
    `</div>`
  );
}

export function hubReviewResultHtml(r, company, t) {
  const lines = [
    ...(r.linked || []).map(
      (x) =>
        `<div><span class="ok">✓</span> ${escR(t("hubrv.linkedLine", { project: x.project, name: x.hub?.name || "", why: t(`hubrv.why.${x.why}`) }))}</div>`,
    ),
    ...(r.creating || []).map(
      (x) =>
        `<div><span class="wt">…</span> ${escR(t("hubrv.creatingLine", { project: x.project, name: x.name }))}</div>`,
    ),
    ...(r.skipped || [])
      .filter((x) => x.code !== "linked")
      .map(
        (x) =>
          `<div><span class="set-warn">⚠</span> ${escR(t(`hubrv.skip.${["unknown", "duplicate", "offline", "stale", "waiting", "hub", "name"].includes(x.code) ? x.code : "hub"}`, { project: x.project, why: x.why || "" }))}</div>`,
      ),
  ];
  const plan =
    r.plan?.url && /^https?:\/\//.test(r.plan.url)
      ? `<a class="den-btn sm primary" data-hub-rv-plan href="${escR(r.plan.url)}" target="_blank" rel="noopener">${escR(t("hubrv.openPlan"))}</a>`
      : "";
  return (
    `<div class="hub-rv-done" role="status" data-hub-rv-done>` +
    `<p class="ok"><b>${escR(company ? t("hubrv.doneTitle", { company }) : t("hubrv.doneTitleNo"))}</b></p>` +
    `<div class="hub-rv-prog">${lines.join("")}</div>` +
    plan +
    `</div>`
  );
}

export function drawHubReview(host, ctx, v) {
  const t = (k, x) => ctx.shell.t(k, x);
  const paint = () => {
    host.innerHTML = hubReviewHtml(v, t);
    wire();
  };
  const load = () =>
    ctx.shell
      .api("GET", "/api/hub/connect-review")
      .then((data) => {
        v.data = data;
        paint();
      })
      .catch(() => {
        host.innerHTML = "";
      });
  const wire = () => {
    host.querySelectorAll("[data-hub-rv-change]").forEach((b) =>
      b.addEventListener("click", () => {
        const p = b.dataset.hubRvChange;
        v.open = p;
        const c = v.sel[p];
        const row = (v.data.rows || []).find((x) => x.project === p);
        v.picked =
          c?.hub ||
          (row?.proposal?.kind === "link" ? row.proposal.hub.id : "") ||
          row?.linked?.id ||
          "";
        paint();
        host.querySelector("[data-hub-pick-q]")?.focus();
      }),
    );
    const pick = host.querySelector("[data-hub-pick]");
    if (pick) {
      const p = pick.dataset.hubPick;
      const q = pick.querySelector("[data-hub-pick-q]");
      q?.addEventListener("input", () => {
        const s = q.value.trim().toLowerCase();
        let shown = 0;
        pick.querySelectorAll("[data-hub-pick-id]").forEach((r) => {
          r.hidden = !!s && !r.dataset.hubPickText.includes(s);
          if (!r.hidden) shown++;
        });
        const none = pick.querySelector("[data-hub-pick-none]");
        if (none) none.hidden = shown > 0;
      });
      pick.querySelectorAll("[data-hub-pick-id]").forEach((r) =>
        r.addEventListener("click", () => {
          v.picked = r.dataset.hubPickId;
          const typed = q?.value || "";
          paint();
          const q2 = host.querySelector("[data-hub-pick-q]");
          if (q2 && typed) {
            q2.value = typed;
            q2.dispatchEvent(new Event("input"));
          }
          host.querySelector("[data-hub-pick-use]")?.focus();
        }),
      );
      pick
        .querySelector("[data-hub-pick-use]")
        ?.addEventListener("click", () => {
          if (v.picked) v.sel[p] = { hub: v.picked };
          v.open = null;
          paint();
        });
      pick
        .querySelector("[data-hub-pick-create]")
        ?.addEventListener("click", () => {
          const row = (v.data.rows || []).find((x) => x.project === p);
          v.sel[p] = { create: row?.name || p };
          v.open = null;
          paint();
        });
      pick
        .querySelector("[data-hub-pick-cancel]")
        ?.addEventListener("click", () => {
          v.open = null;
          paint();
        });
    }
    host
      .querySelectorAll("[data-hub-rv-retry]")
      .forEach((b) => b.addEventListener("click", () => void load()));
    const apply = host.querySelector("[data-hub-rv-apply]");
    apply?.addEventListener("click", () => {
      const rows = hubReviewAsks(v.data.rows, v.sel);
      if (!rows.length) return;
      host
        .querySelectorAll("button, input")
        .forEach((x) => (x.disabled = true));
      ctx.shell
        .busyAction(
          "link",
          (headers) =>
            ctx.shell.api(
              "POST",
              "/api/hub/connect-review",
              { rows },
              { headers },
            ),
          {
            button: apply,
            success: (r) => {
              const names = (r?.linked ?? []).map((x) => x?.project);
              return names.length
                ? t("busy.linkS", { n: names.length, names: listWords(names) })
                : t("hubrv.asked");
            },
            onFail: (e) => {
              const err = host.querySelector(".rt-err");
              if (err) {
                err.hidden = false;
                err.textContent = e?.message || t("busy.linkF");
              }
            },
          },
        )
        .then((r) => {
          if (r) {
            v.result = r;
            v.sel = {};
            v.open = null;
            void load();
          } else
            host
              .querySelectorAll("button, input")
              .forEach((x) => (x.disabled = false));
        });
    });
  };
  return load();
}

export function renderRotation(host, ctx) {
  const err = () => host.querySelector(".rt-err");
  const fail = (x) => {
    const e = err();
    if (e) {
      e.textContent = x?.message || L("set.ui.notSaved", "Not saved");
      e.hidden = false;
    }
  };
  const load = () => {
    if (ctx.shell?.configInvalid?.() === true) {
      host.innerHTML = `<div class="set-note">${escR(L("set.ui.rot.fixConfig", "Fix the config first: the org's rotation is read from it."))}</div>`;
      return Promise.resolve();
    }
    return ctx.shell
      .api("GET", "/api/agents/rotation?choices=1")
      .then((b) => {
        host.innerHTML = rotationHtml(b || {});
        wireAdd(b?.choices || {});
      })
      .catch((x) => {
        host.innerHTML = `<div class="set-note">${escR(L("set.ui.rot.loadFailed", "The rotation settings did not load."))}</div>`;
      });
  };
  let picks = {};
  const wireAdd = (c) => {
    picks = {};
    for (const [kind, id] of [
      ["agent", "rot-a-agent"],
      ["persona", "rot-a-persona"],
      ["workspace", "rot-a-ws"],
      ["service", "rot-a-service"],
    ])
      picks[kind] = wireCombo(host, id, { items: () => rotPickItems(kind, c) });
    showFor();
  };
  const showFor = () => {
    const scope = host.querySelector("#rot-a-scope")?.value;
    const key = host.querySelector("#rot-a-key")?.value;
    for (const el of host.querySelectorAll(".rot-add [data-for]"))
      el.hidden = !el.dataset.for.split(" ").includes(scope);
    for (const el of host.querySelectorAll(".rot-add [data-val]"))
      el.hidden = el.dataset.val !== key;
    const n = host.querySelector("#rot-a-n");
    const never = host.querySelector("#rot-a-never");
    if (n && never) n.disabled = never.checked;
  };
  const targetOf = (scope) => {
    const v = (k) => picks[k]?.value() || "";
    if (scope === "persona-workspace")
      return v("persona") && v("workspace")
        ? `${v("persona")}@${v("workspace")}`
        : "";
    return v(scope);
  };
  const valueOf = (key) => {
    if (key === "on_due") return host.querySelector("#rot-a-due").value;
    if (key === "on_pr_merged")
      return host.querySelector("#rot-a-pr").value === "true";
    if (key !== "after_compactions")
      return rotationValue(key, host.querySelector(`#rot-a-${key}`).value);
    if (host.querySelector("#rot-a-never").checked) return "never";
    return Number(host.querySelector("#rot-a-n").value);
  };
  const put = async (body, pressed) => {
    try {
      await rotPut(ctx, body, pressed);
      await load();
    } catch (x) {
      fail(x);
    }
  };
  host.addEventListener("change", (e) => {
    const k = e.target.closest("[data-rot-key]")?.dataset.rotKey;
    if (
      ["rot-a-scope", "rot-a-key", "rot-a-never"].includes(e.target.id) ||
      e.target.closest?.(".rot-add")
    ) {
      showFor();
      return;
    }
    if (!k || e.target.tagName !== "SELECT")
      return;
    const v = e.target.value;
    void put({
      scope: "install",
      key: k,
      value: v === "" ? null : rotationValue(k, v),
    });
  });
  host.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const key = b.dataset.rotSave;
    if (key) {
      const v = host.querySelector(`#rot-${key}`)?.value.trim();
      void put(
        {
          scope: "install",
          key,
          value: v ? rotationValue(key, v) : null,
        },
        b,
      );
    } else if (b.hasAttribute("data-rot-clear"))
      void put(
        {
          scope: b.dataset.scope,
          target: b.dataset.target,
          key: b.dataset.key,
          value: null,
        },
        b,
      );
  });
  host.addEventListener("submit", (e) => {
    const f = e.target.closest("[data-rot-add]");
    if (!f) return;
    e.preventDefault();
    const key = f.querySelector("#rot-a-key").value;
    const scope = f.querySelector("#rot-a-scope").value;
    const target = targetOf(scope);
    if (!target) {
      fail({
        message:
          scope === "persona-workspace"
            ? L("set.ui.rot.pickPW", "Pick a persona and a project.")
            : L(
                `set.ui.rot.pick.${scope}`,
                `Pick ${withArticle((ROT_SCOPES.find((x) => x[0] === scope) || [scope, scope])[1].toLowerCase())}.`,
              ),
      });
      return;
    }
    void put({ scope, target, key, value: valueOf(key) }, e.submitter);
  });
  void load();
}

async function rotPut(ctx, body, pressed) {
  const release =
    globalThis.window?.denShell?.holdDots?.(pressed) ?? (async () => {});
  try {
    await ctx.shell.api("PUT", "/api/agents/rotation", body);
  } finally {
    await release();
  }
}

let rotFor = null;
let rotUsed = false;
if (typeof window !== "undefined") {
  window.addEventListener("den:settings-discarded", () => {
    rotFor = null;
    rotUsed = false;
  });
  window.addEventListener("den:settings-committed", () => {
    if (rotUsed) rotFor = null;
    rotUsed = false;
  });
}

const ROT_KEY_EN = Object.fromEntries(ROT_KEYS);
const ROT_OPTS = {
  on_due: ["auto", "ask", "off"],
  on_pr_merged: ["true", "false"],
};
const rotKeyL = (k) => L(`set.ui.rot.key.${k}`, ROT_KEY_EN[k] ?? k);
const rotScopeL = (s) => {
  const x = ROT_SCOPES.find((r) => r[0] === s);
  return x ? L(`set.ui.rot.scope.${s}`, x[1]) : s;
};
const rotText = (v) => (v === undefined || v === null ? "" : String(v));
function rotWord(k, v) {
  const s = rotText(v);
  if (k === "on_due")
    return (
      {
        auto: L("set.ui.rot.auto", "Auto"),
        ask: L("set.ui.rot.ask", "Ask"),
        off: L("set.ui.off", "Off"),
      }[s] ?? s
    );
  if (k === "on_pr_merged")
    return s === "true"
      ? L("set.ui.rot.relaunch", "Relaunch")
      : s === "false"
        ? L("set.ui.rot.keep", "Keep going")
        : s;
  return s;
}

function rotFields(id, vals, none, help) {
  return Object.keys(ROT_KEY_EN).map((k) => {
    const base = {
      id: `${id}|${k}`,
      label: rotKeyL(k),
      ...(help(k) ? { help: help(k) } : {}),
      value: rotText(vals[k]),
    };
    if (!ROT_OPTS[k]) return { kind: "text", ...base, placeholder: none(k) };
    return {
      kind: "picker",
      ...base,
      options: [
        { value: "", label: none(k) },
        ...ROT_OPTS[k].map((o) => ({ value: o, label: rotWord(k, o) })),
      ],
    };
  });
}

function rotTargets(c) {
  const item = (scope, id, label, hint) => ({
    value: `${scope}:${id}`,
    label,
    ...(hint ? { hint } : {}),
  });
  const of = {
    "persona-workspace": (c.personas || []).flatMap((p) =>
      (c.workspaces || []).map((w) => {
        const id = `${p.id}@${w.id}`;
        return item(
          "persona-workspace",
          id,
          rotTargetName("persona-workspace", id, c).name,
        );
      }),
    ),
  };
  return ROT_SCOPES.map(([scope]) => ({
    id: scope,
    label: rotScopeL(scope),
    items:
      of[scope] ??
      rotPickItems(scope, c).map((x) => item(scope, x.id, x.label, x.sub)),
  })).filter((g) => g.items.length);
}

renderRotation.shell = async (ctx, row) => {
  const head = {
    kind: "action",
    id: row.id,
    label: row.label,
    help: row.description,
    buttons: [],
  };
  if (ctx.shell?.configInvalid?.() === true)
    return {
      ...head,
      status: ctx.shell.t("set.ui.rot.fixConfig"),
    };
  let b;
  try {
    b = (await ctx.shell.api("GET", "/api/agents/rotation?choices=1")) || {};
  } catch {
    return {
      ...head,
      status: L("set.ui.rot.loadFailed", "The rotation settings did not load."),
    };
  }
  const c = b.choices || {};
  const inst = b.install || {};
  const fromOrg = (k) => b.org?.[k] !== undefined;
  const inherit = (k) =>
    L("set.ui.rot.inherit", "inherit ({v})", {
      v: rotText(fromOrg(k) ? b.org[k] : b.defaults?.[k]),
    });
  const source = (k) =>
    inst[k] !== undefined
      ? L("set.ui.rot.install", "this install")
      : fromOrg(k)
        ? ctx.shell.t("set.ui.rot.org", { v: rotText(b.org[k]) })
        : L("set.ui.rot.default", "default: {v}", {
            v: rotText(b.defaults?.[k]),
          });
  const overrides = [];
  for (const [scope, byTarget] of Object.entries(b.overrides || {}))
    for (const [target, vals] of Object.entries(byTarget || {}))
      for (const [k, v] of Object.entries(vals || {})) {
        const who = rotTargetName(scope, target, c);
        const setting = rotKeyL(k);
        overrides.push({
          title: who.gone
            ? L("set.ui.rot.gone", "{name} (gone)", { name: who.name })
            : who.name,
          kind: escR(rotScopeL(scope)),
          reason: escR(`${setting}: ${rotWord(k, v)}`),
          actions: [
            {
              label: who.gone
                ? L("set.ui.rot.remove", "Remove")
                : L("set.ui.rot.clear", "Clear"),
              action: `${row.id}|clear|${scope}|${k}|${target}`,
              attrs: {
                "data-dn-queue": true,
                "aria-label": L(
                  who.gone ? "set.ui.rot.removeX" : "set.ui.rot.clearX",
                  who.gone
                    ? "Remove {setting} for {name}"
                    : "Clear {setting} for {name}",
                  { setting, name: who.name },
                ),
              },
            },
          ],
        });
      }
  const groups = rotTargets(c);
  const chosen = groups.some((g) => g.items.some((i) => i.value === rotFor))
    ? rotFor
    : null;
  const [scope, ...rest] = String(chosen ?? "").split(":");
  const target = rest.join(":");
  return [
    head,
    ...rotFields(row.id, inst, inherit, source),
    {
      kind: "list",
      id: `${row.id}|overrides`,
      label: L("set.ui.rot.caption", "Overrides (the most specific wins)"),
      rows: overrides,
      empty: L(
        "set.ui.rot.none",
        "No overrides: every agent uses this install's values.",
      ),
    },
    {
      kind: "searchpicker",
      id: `${row.id}|for`,
      label: L("set.ui.rot.add", "Add override"),
      attrs: { "data-dn-apply": true },
      value: chosen,
      groups,
    },
    ...(chosen
      ? rotFields(
          `${row.id}|ov`,
          b.overrides?.[scope]?.[target] || {},
          () => L("set.ui.rot.noOverride", "No override"),
          () => "",
        )
      : []),
  ];
};

renderRotation.act = async (action, ctx, el, value) => {
  const [, verb, ...rest] = String(action).split("|");
  if (verb === "for") {
    rotFor = value == null || value === "" ? null : String(value);
    return true;
  }
  const val = (k) =>
    value == null || String(value).trim() === ""
      ? null
      : rotationValue(k, value);
  let body;
  if (verb === "clear") {
    const [scope, key, ...target] = rest;
    body = { scope, target: target.join("|"), key, value: null };
  } else if (verb === "ov" && rotFor && ROT_KEY_EN[rest[0]]) {
    const [scope, ...target] = rotFor.split(":");
    body = {
      scope,
      target: target.join(":"),
      key: rest[0],
      value: val(rest[0]),
    };
  } else if (ROT_KEY_EN[verb])
    body = { scope: "install", key: verb, value: val(verb) };
  else return false;
  try {
    await rotPut(ctx, body, el);
    if (verb === "ov") rotUsed = true;
  } catch {
    throw new Error(L("set.ui.notSaved", "Not saved"));
  }
  return true;
};
