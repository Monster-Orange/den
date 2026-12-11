import { restartDen } from "/updates/ui/restart-den.js";
import {
  followRestarts,
  mergeLive,
  restartResultHtml,
  wireRestartNow,
} from "/updates/ui/restart-result.js";
import { escR } from "./settings-ui-runtimes.js";
import { L } from "./settings-common.js";
import { drawHub } from "./settings-ui-hub-project.js";

export const HUB_FLASH = {
  connected: [true, "Connected to Hub."],
  denied: [false, "Not connected: the request was declined on Hub."],
  expired: [
    false,
    "That connect link was used or too old: press Connect again.",
  ],
  failed: [false, "Connect didn't finish: press Connect again."],
};

const eNote = (n) => (n ? ` ${escR(n)}` : "");

function editionsHtml(e) {
  if (!e) return "";
  const lines = [];
  if (e.teamsHost)
    lines.push(
      `<p class="set-note"><b>Den Hub for Teams:</b> ${escR(L("set.ui.hub.teams", "a shared Hub at {host}.", { host: e.teamsHost }))}${eNote(e.teamsNote)}</p>`,
    );
  if (e.enterpriseDomain)
    lines.push(
      `<p class="set-note"><b>Den Hub for Enterprise:</b> ${escR(L("set.ui.hub.ent", "your own isolated runtime, at your own domain or a unique subdomain on {domain}.", { domain: e.enterpriseDomain }))}${eNote(e.enterpriseNote)}</p>`,
    );
  if (lines.length && /^https:\/\//.test(e.talkUrl || ""))
    lines.push(
      `<p class="set-note"><a href="${escR(e.talkUrl)}" target="_blank" rel="noopener">${escR(L("set.ui.hub.talk", "Talk to us"))} ↗</a></p>`,
    );
  return lines.length ? `<div class="hub-eds">${lines.join("")}</div>` : "";
}

export function hubAddressProblem(v) {
  const url = String(v ?? "").trim();
  if (!url) return null;
  let u;
  try {
    u = new URL(url);
  } catch {
    return L(
      "set.ui.hub.addrNotUrl",
      "That isn't a web address. It starts with https://",
    );
  }
  const local =
    ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) ||
    u.hostname.endsWith(".localhost");
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local))
    return L(
      "set.ui.hub.addrHttps",
      "Hub's address must start with https:// (http:// only for this machine).",
    );
  return null;
}

function hubAddressHtml(b) {
  return (
    `<form class="hub-addr" data-hub-addr>` +
    `<label for="hub-addr">${escR(L("set.ui.hub.address", "Hub's address"))}</label> ` +
    `<input type="url" id="hub-addr" class="den-mono" spellcheck="false" autocomplete="url" placeholder="https://hub.example.com" value="${escR(b.url || b.defaultUrl || "")}">` +
    ` <button type="submit" class="den-btn sm" data-hub-action="save-url">${escR(L("set.ui.hub.save", "Save"))}</button>` +
    (b.url
      ? ` <button type="button" class="den-btn sm" data-hub-action="clear-url">${escR(L("set.ui.hub.clear", "Clear"))}</button>`
      : "") +
    `</form>` +
    `<p class="set-note set-warn" data-hub-addr-problem role="status" hidden></p>` +
    `<p class="set-note" data-hub-addr-note>${escR(L("set.ui.hub.saveNote", "Save keeps it in your settings and restarts Den. Clear disconnects; agents lose Hub's tools when they next restart."))}</p>`
  );
}

const HUB_FALLBACK_KEYS = {
  "old-hub": "hub.cw.fb.oldHub",
  "other-list": "hub.cw.fb.otherList",
  "bad-answer": "hub.cw.fb.badAnswer",
  rebind: "hub.cw.fb.rebind",
  "too-many": "hub.cw.fb.tooMany",
  "too-big": "hub.cw.fb.tooBig",
  "bad-key": "hub.cw.fb.badKey",
  twice: "hub.cw.fb.twice",
};
export function hubConnectWords(w, t = (k) => k, head = true) {
  const out = [];
  if (!w || typeof w !== "object") return out;
  if (head)
    out.push(
      w.team ? t("hub.cw.done", { company: w.team }) : t("hub.cw.doneNoCo"),
    );
  const g = w.grant;
  if (g && typeof g === "object") {
    if (typeof g.fallback === "string") {
      const k = HUB_FALLBACK_KEYS[g.fallback];
      if (k) out.push(t(k));
    } else {
      const n = Number(g.linked) || 0;
      const made = Number(g.created) || 0;
      if (n)
        out.push(
          made ? t("hub.cw.linkedNew", { n, made }) : t("hub.cw.linked", { n }),
        );
      for (const x of Array.isArray(g.skipped) ? g.skipped : []) {
        const key = String(x?.key ?? "");
        const detail = typeof x?.detail === "string" ? x.detail : "";
        if (x?.why === "permission")
          out.push(
            detail
              ? t("hub.cw.notCreatedWhy", { key, detail })
              : t("hub.cw.notCreated", { key }),
          );
        else if (x?.why === "failed")
          out.push(
            detail
              ? t("hub.cw.notDoneWhy", { key, detail })
              : t("hub.cw.notDone", { key }),
          );
        else out.push(t("hub.cw.later", { key }));
      }
    }
  }
  const r = w.review;
  if (r && r.cannot) out.push(t("hub.cw.cannot"));
  else if (r && Number(r.n) > 0)
    out.push(t("hub.cw.review", { n: Number(r.n) }));
  return out;
}

export function hubDenUrlHtml(d) {
  if (!d || !d.url) return "";
  return `<p class="set-note set-warn" data-hub-den-url="refused" role="status">${escR(
    L(
      "set.ui.hub.denUrlRefused",
      "Hub didn't take this Den's address ({url}): {why}",
      {
        url: d.url,
        why: d.error || String(d.status || ""),
      },
    ),
  )}</p>`;
}

export function hubHtml(b, flash, t = (k) => k) {
  b = b || { configured: false };
  const state = b.configured
    ? b.state || (b.connected ? "connected" : "no_token")
    : "no_token";
  const note = (t, attr) => `<p class="set-note" ${attr}>${escR(t)}</p>`;
  const flashText = flash
    ? flash.words
      ? hubConnectWords(flash.words, t).join(" ")
      : flash.message
    : "";
  const flashHtml = flash
    ? `<p class="set-note hub-flash ${flash.ok ? "ok" : "warn"}" role="status" data-hub-flash="${flash.ok ? "ok" : "failed"}">${escR(flashText)}</p>`
    : "";
  if (state === "bad_config")
    return (
      flashHtml +
      note(
        b.problem || L("set.ui.hub.badConfig", "hub in user.yml is not valid"),
        "data-hub-problem",
      ) +
      hubAddressHtml(b) +
      `<div class="rt-err" role="alert" hidden></div>`
    );
  if (state === "no_token")
    return (
      flashHtml +
      `<form class="hub-connect" data-hub-connect>` +
      `<label for="hub-url">${escR(L("set.ui.hub.address", "Hub's address"))}</label> ` +
      `<input type="url" id="hub-url" class="den-mono" spellcheck="false" autocomplete="url" placeholder="https://hub.example.com" value="${escR(b.url || b.defaultUrl || "")}">` +
      ` <button type="submit" class="den-btn sm primary" data-hub-action="connect">${escR(L("set.ui.hub.connect", "Connect"))}</button>` +
      ` <button type="button" class="den-btn sm" data-hub-action="save-url">${escR(L("set.ui.hub.save", "Save"))}</button>` +
      (b.url
        ? ` <button type="button" class="den-btn sm" data-hub-action="clear-url">${escR(L("set.ui.hub.clear", "Clear"))}</button>`
        : "") +
      `</form>` +
      `<p class="set-note set-warn" data-hub-addr-problem role="status" hidden></p>` +
      (b.url
        ? ""
        : `<p class="set-note" data-hub-empty>${escR(L("set.ui.hub.empty", "No Hub yet. Type your company's Hub address, then Connect. Save only keeps the address."))}</p>`) +
      `<p class="set-note" data-hub-connect-does>${escR(L("set.ui.hub.connectLinks", "After Connect, each project here shows its suggested Hub project. Check them, then press Connect and link all."))}</p>` +
      `<p class="set-note">${escR(L("set.ui.hub.connectNote", "Connect opens Hub. Sign in there and approve this install; you come back here connected. The token is kept in this install's secrets store, never shown."))}</p>` +
      editionsHtml(b.editions) +
      (b.problem && b.url && !/^not connected yet/.test(b.problem)
        ? note(b.problem, "data-hub-problem")
        : "") +
      `<div class="rt-err" role="alert" hidden></div>`
    );
  const status = {
    connected: ["ok", L("set.ui.hub.connected", "Connected")],
    rejected: ["warn", L("set.ui.hub.rejected", "Token not accepted")],
    forbidden: ["warn", L("set.ui.hub.forbidden", "Not allowed")],
    unreachable: ["warn", L("set.ui.hub.unreachable", "Can't reach Hub")],
  }[state] || ["warn", L("set.ui.hub.notConnected", "Not connected")];
  const team = b.team
    ? b.teamUrl && /^https?:\/\//i.test(b.teamUrl)
      ? `<a href="${escR(b.teamUrl)}">${escR(b.team)}</a>`
      : escR(b.team)
    : "";
  const first = state === "connected" && !!team;
  const host = String(b.url || "").replace(/^https?:\/\//, "");
  const coSub = [
    host,
    b.role === "owner" || b.role === "member"
      ? t("hubrv.youAre", { role: t(`hubrv.role.${b.role}`) })
      : "",
    b.login ? t("hubrv.signedAs", { login: b.login }) : "",
  ].filter(Boolean);
  const switchBtn = `<button type="button" class="den-btn sm" data-hub-action="switch" data-hub-switch>${escR(t("hubrv.switch"))}</button> `;
  const rows = [
    ["Hub", `<span class="den-mono">${escR(b.url || "")}</span>`],
    [
      L("set.ui.hub.status", "Status"),
      `<span class="set-tag ${status[0]}" data-hub-state="${escR(state)}">${escR(status[1])}</span>`,
    ],
    ...(team && !first ? [[L("set.ui.hub.company", "Company"), team]] : []),
    ...(b.role && !first ? [[L("set.ui.hub.role", "Role"), escR(b.role)]] : []),
    ...(b.login && !first
      ? [[L("set.ui.hub.signedInAs", "Signed in as"), escR(b.login)]]
      : []),
    ...(b.label
      ? [[L("set.ui.hub.thisInstall", "This install"), escR(b.label)]]
      : []),
  ];
  const why =
    state === "rejected"
      ? L(
          "set.ui.hub.whyRejected",
          "Hub no longer accepts this install's token (revoked or expired). Reconnect signs you in again.",
        )
      : state === "forbidden"
        ? L(
            "set.ui.hub.whyForbidden",
            "Your role on Hub no longer allows connecting installs. Ask a Hub admin to change your role, then Reconnect.",
          )
        : state === "unreachable"
          ? b.problem || L("set.ui.hub.noAnswer", "Hub didn't answer.")
          : b.legacy
            ? t("hub.legacy")
            : "";
  const tools =
    `<label class="hub-tools"><input type="checkbox" id="hub-allow-tools"${b.allowTools !== false ? " checked" : ""}> ${escR(L("set.ui.hub.tools", "Agents use Hub's tools without asking"))}</label>` +
    `<p class="set-note" data-hub-tools-note>${escR(
      b.allowTools !== false
        ? L(
            "set.ui.hub.toolsOn",
            "Agents can publish and comment in Hub without asking; writes are versioned and stay in this install's team.", // words-ok: moved word for word into the catalog (0.4.45)
          )
        : L("set.ui.hub.toolsOff", "Agents ask before each Hub tool runs."),
    )}</p>`;
  const acts =
    `<div class="hub-acts">` +
    (state === "rejected" || b.legacy
      ? `<button type="button" class="den-btn sm primary" data-hub-action="connect">${escR(t("hub.reconnect"))}</button> `
      : state === "connected"
        ? switchBtn
        : "") +
    (first
      ? `<button type="button" class="den-btn sm" data-hub-action="address" aria-expanded="false">${escR(t("hub.addressMore"))}</button> `
      : "") +
    `<button type="button" class="den-btn sm" data-hub-action="disconnect">${escR(L("set.ui.hub.disconnect", "Disconnect"))}</button>` +
    `</div>`;
  const justMore =
    first && flash?.ok && flash.words
      ? hubConnectWords(flash.words, t, false).join(" ")
      : "";
  const just =
    first && flash?.ok
      ? `<p class="set-note ok hub-just" role="status" data-hub-flash="ok" data-hub-just>${escR(t("hub.justConnected", { company: b.team, host }))} ${switchBtn}</p>` +
        (justMore
          ? `<p class="set-note" data-hub-words>${escR(justMore)}</p>`
          : "")
      : "";
  const head = first
    ? `<div class="hub-co" data-hub-co>` +
      `<div><b class="hub-co-name" data-hub-co-name>${team}</b>` +
      (coSub.length
        ? `<p class="set-note" data-hub-co-sub>${escR(coSub.join(" · "))}</p>`
        : "") +
      `</div>${acts}</div>`
    : "";
  const sw =
    b.switching && typeof b.switching.to === "string"
      ? `<p class="set-note set-warn" role="status" data-hub-switching>${escR(t("hub.switching", { to: b.switching.to, from: b.url || "" }))} ` +
        `<button type="button" class="den-btn sm primary" data-hub-action="connect" data-hub-switch-signin>${escR(t("hub.switchSignin"))}</button></p>`
      : b.switchEnded && typeof b.switchEnded.to === "string"
        ? `<p class="set-note" role="status" data-hub-switch-ended>${escR(t("hub.switchEnded", { to: b.switchEnded.to, from: b.url || "" }))}</p>`
        : "";
  return (
    (just || flashHtml) +
    sw +
    head +
    (first
      ? `<div data-hub-addr-wrap hidden>${hubAddressHtml(b)}</div>`
      : hubAddressHtml(b)) +
    `<dl class="hub-st" data-hub>` +
    rows.map(([k, v]) => `<dt>${escR(k)}</dt><dd>${v}</dd>`).join("") +
    `</dl>` +
    (why ? note(why, "data-hub-problem") : "") +
    hubDenUrlHtml(b.denUrl) +
    (first ? "" : acts) +
    `<div class="hub-confirm" data-hub-confirm hidden>` +
    `<p class="set-note set-warn">${escR(L("set.ui.hub.disconnectWarn", "This revokes this Den's Hub key on Hub. Agents lose Hub until you Connect again."))}</p>` +
    `<button type="button" class="den-btn sm primary" data-hub-action="disconnect-yes">${escR(L("set.ui.hub.disconnect", "Disconnect"))}</button> ` +
    `<button type="button" class="den-btn sm" data-hub-action="disconnect-no">${escR(L("set.ui.cancel", "Cancel"))}</button>` +
    `</div>` +
    `<div class="rt-err" role="alert" hidden></div>` +
    tools
  );
}

export function wireHubAddress(host, ctx, err, busy) {
  const input =
    host.querySelector("#hub-addr") || host.querySelector("#hub-url");
  const problem = host.querySelector("[data-hub-addr-problem]");
  const save = host.querySelector('[data-hub-action="save-url"]');
  const clear = host.querySelector('[data-hub-action="clear-url"]');
  if (!input || !save) return;
  const check = () => {
    const p = hubAddressProblem(input.value);
    if (problem) {
      problem.hidden = !p;
      problem.textContent = p || "";
    }
    save.disabled = !!p || !input.value.trim();
    return p;
  };
  input.addEventListener("input", check);
  check();
  const t = (k, v) => ctx.shell.t(k, v);
  const connected = !!host.querySelector("[data-hub]");
  const was = input.defaultValue.trim().replace(/\/+$/, "");
  const apply = async (url, button) => {
    busy(true);
    err("");
    try {
      const r = await ctx.shell.busyAction(
        "save",
        async (headers) => {
          if (connected && url !== was)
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
        { button, onFail: (e) => err(e?.message || t("busy.saveF")) },
      );
      if (!r) return busy(false);
      await restartDen({ from: "settings" });
      await drawHub(host, ctx, null, {
        ok: true,
        message: url
          ? L(
              "set.ui.hub.saved",
              "Saved. Den restarted with Hub's new address.",
            )
          : L("set.ui.hub.cleared", "Cleared. Den restarted without Hub."),
      });
    } catch (e) {
      busy(false);
      err(e?.message || t("busy.saveF"));
    }
  };
  const submit = (ev) => {
    ev?.preventDefault?.();
    if (check()) return;
    void apply(input.value.trim().replace(/\/+$/, ""), save);
  };
  save.addEventListener("click", submit);
  host.querySelector("[data-hub-addr]")?.addEventListener("submit", submit);
  clear?.addEventListener("click", () => void apply(null, clear));
}

export function restartOfferHtml(all) {
  const agents = (Array.isArray(all) ? all : []).filter(
    (a) => a?.stale?.adds?.length || a?.stale?.drops?.length,
  );
  const n = agents.length;
  if (!n) return "";
  const adds = agents.some((a) => a?.stale?.adds?.length);
  const who = n === 1 ? "1 agent" : `${n} agents`;
  const what = adds
    ? `${who} started before Hub was connected, so ${n === 1 ? "it doesn't" : "they don't"} have Hub's tools yet.`
    : `${who} started while Hub was connected, so ${n === 1 ? "it still lists" : "they still list"} Hub's tools.`;
  return (
    `<div class="hub-restart" data-hub-restart="${n}">` +
    `<p class="set-note">${escR(what)} A restart keeps each conversation and never cuts a turn.</p>` +
    `<button type="button" class="den-btn sm primary" data-hub-action="restart-stale">Restart ${escR(who)} at ${n === 1 ? "its" : "their"} next idle</button>` +
    `</div>`
  );
}

function wireRestartResult(box, ctx) {
  wireRestartNow(box, {
    api: (...a) => ctx.shell.api(...a),
    busyAction: ctx.shell.busyAction?.bind(ctx.shell),
    holdDots: (b) => window.denShell?.holdDots?.(b),
    t: (k, v) => ctx.shell.t(k, v),
  });
}

function followRestartResult(box, ctx, plan) {
  let shown = Array.isArray(plan) ? plan : [];
  if (!shown.length) return;
  const f = followRestarts({
    api: (...a) => ctx.shell.api(...a),
    onRows: (rows) => {
      if (!box.isConnected) return f.stop();
      const next = mergeLive(shown, rows);
      if (JSON.stringify(next) === JSON.stringify(shown)) return;
      shown = next;
      if (!shown.length) {
        f.stop();
        box.remove();
        return;
      }
      box.innerHTML = restartResultHtml(shown, (k, v) => ctx.shell.t(k, v));
      wireRestartResult(box, ctx);
    },
  });
}

export function offerRestart(host, ctx, fresh) {
  return ctx.shell
    .api("GET", `/api/agents/stale${fresh ? "?fresh=1" : ""}`)
    .then((r) => {
      const html = restartOfferHtml(r?.agents);
      if (!html) return;
      host.insertAdjacentHTML("beforeend", html);
      const box = host.querySelector("[data-hub-restart]");
      const btn = box?.querySelector('[data-hub-action="restart-stale"]');
      btn?.addEventListener("click", () => {
        const release = window.denShell?.holdDots?.(btn) ?? (async () => {});
        ctx.shell
          .api("POST", "/api/agents/restart-stale", { only: "hub" })
          .finally(release)
          .then((x) => {
            box.innerHTML = restartResultHtml(x?.agents, (k, v) =>
              ctx.shell.t(k, v),
            );
            wireRestartResult(box, ctx);
            followRestartResult(box, ctx, x?.agents);
          })
          .catch((e) => {
            box.insertAdjacentHTML(
              "beforeend",
              `<p class="set-note set-warn" role="alert">${escR(e?.message || "Not restarted")}</p>`,
            );
          });
      });
    })
    .catch(() => undefined);
}

export function takeHubFlash() {
  try {
    const u = new URL(location.href);
    const v = u.searchParams.get("hub");
    if (!v) return null;
    u.searchParams.delete("hub");
    history.replaceState(history.state, "", u.pathname + u.search + u.hash);
    return v;
  } catch {
    return null;
  }
}
