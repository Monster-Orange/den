import { rankCommands } from "/page-frame/ui/topbar.js";
import { timeHtml } from "/kit/time.js";
import { buttonHtml } from "/kit/button.js";
import { codeInputHtml, wireCodeInput } from "/kit/code-input.js";


function esc(v) {
  return String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}

export function suggestPage(pathname, items, rank = rankCommands) {
  const slug = String(pathname || "")
    .split("/")
    .filter(Boolean)
    .pop()
    ?.replace(/\.html?$/i, "")
    .toLowerCase();
  if (!slug) return null;
  const tries = [slug, ...slug.split(/[-_.\s]+/).filter((w) => w.length > 1)];
  for (let n = slug.length - 1; n >= 2; n--) tries.push(slug.slice(0, n));
  for (const q of tries) {
    const hit = rank(items, q, { limit: 1 })[0];
    if (hit) return hit;
  }
  return null;
}

export function detailsText(d, page = "") {
  return [
    `Den ${d.version ?? "unknown"}`,
    `Status ${d.status}`,
    d.status === 500
      ? `Route ${d.method ?? "GET"} ${d.route ?? ""}`
      : `Path ${d.path ?? ""}`,
    `Request ${d.requestId}`,
    `Time ${d.time}`,
    ...(page ? [`Page ${page}`] : []),
    ...(d.engine ? [d.engine.message] : []),
  ].join("\n");
}

function pageItems(sh) {
  const st = sh.getState?.() ?? {};
  const rows = (sh.orderedNav?.() ?? sh.nav?.() ?? [])
    .filter((n) => !n.when || n.when(st))
    .map((n) => ({
      label: sh.t(n.label),
      keywords: [n.id, ...(n.keywords ?? [])],
      href: n.href,
    }));
  rows.push({
    label: sh.t("n.settings"),
    keywords: ["settings", "preferences"],
    href: "/settings",
  });
  return rows;
}

function readData() {
  try {
    return JSON.parse(document.getElementById("den-error")?.textContent ?? "");
  } catch {
    return null;
  }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    /* empty */
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand("copy");
  } catch {
    /* empty */
  }
  ta.remove();
}

async function copy(text, btn, t) {
  await copyText(text);
  const label = btn.textContent;
  btn.textContent = t("err.copied");
  setTimeout(() => (btn.textContent = label), 1500);
}

function withCmd(text, cmd) {
  return esc(text).replace("\u0000", `<code class="mono">${esc(cmd)}</code>`);
}

function withHost(t, key, vars) {
  const marks = {};
  const v = { ...vars };
  for (const k of ["host", "target", "user"])
    if (k in v) {
      marks[k] = v[k];
      v[k] = `\u0001${k}\u0001`;
    }
  let out = esc(t(key, v));
  for (const [k, val] of Object.entries(marks))
    out = out.split(`\u0001${k}\u0001`).join(`<b>${esc(val)}</b>`);
  return out;
}

const COPY_ICON =
  '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5v-.5a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5h.5"/></svg>';

function cmdLine(id, cmd, t, extra = "") {
  return (
    `<div class="den-cmd" data-cmd="${esc(id)}">` +
    `<pre class="code" id="${esc(id)}">${esc(cmd)}</pre>` +
    `<button type="button" class="den-btn den-copy" data-copy-for="${esc(id)}" aria-label="${esc(t("err.signin.copy"))}" title="${esc(t("err.signin.copy"))}">` +
    `${COPY_ICON}<span class="den-copied" aria-live="polite"></span></button>` +
    extra +
    `</div>`
  );
}

function wireCopy(root, t) {
  root.querySelectorAll("button[data-copy-for]").forEach((b) => {
    if (b.dataset.wired) return;
    b.dataset.wired = "1";
    let timer = null;
    b.addEventListener("click", async () => {
      const pre = root.querySelector(`#${CSS.escape(b.dataset.copyFor)}`);
      await copyText(pre?.textContent ?? "");
      const note = b.querySelector(".den-copied");
      if (!note) return;
      note.textContent = t("err.copied");
      b.classList.add("done");
      clearTimeout(timer);
      timer = setTimeout(() => {
        note.textContent = "";
        b.classList.remove("done");
      }, 1500);
    });
  });
}

export function countdownText(ms) {
  const s = Math.max(0, Math.ceil(Number(ms) / 1000) || 0);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function keepApproveKey(b) {
  if (!b || typeof b.approveKey !== "string") return;
  try {
    localStorage.setItem("den.approveKey", b.approveKey);
  } catch {
    /* empty */
  }
}

const LEAVE_WAIT_MS = 1500;
let leavePair = () => Promise.resolve();

function goSignedIn(url) {
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    location.replace(landingOverride || url);
  };
  setTimeout(go, LEAVE_WAIT_MS);
  let left;
  try {
    left = Promise.resolve(leavePair());
  } catch {
    left = Promise.resolve();
  }
  left.then(go, go);
}

export function safeLanding(raw, origin) {
  const v = String(raw ?? "");
  for (const c of v) {
    const n = c.charCodeAt(0);
    if (n < 0x20 || n === 0x7f) return "/";
  }
  if (!v.startsWith("/") || v.startsWith("//") || v.includes("\\")) return "/";
  let u;
  try {
    u = new URL(v, origin);
  } catch {
    return "/";
  }
  if (u.origin !== origin || u.pathname === "/auth") return "/";
  return u.pathname + u.search + u.hash;
}

export function landingAfterSignIn(loc, origin = loc.origin) {
  if (loc.pathname !== "/signin" && loc.pathname !== "/auth")
    return loc.pathname + loc.search + loc.hash;
  return safeLanding(
    new URLSearchParams(loc.search).get("next") || "/",
    origin,
  );
}

function githubBlock(s, t) {
  const g = s.github;
  if (!g || s.localhost || g.state === "no_client_id" || g.state === "claim")
    return "";
  const host = s.machine || "";
  const ready = g.state === "ready";
  const step1 = withHost(t, "err.signin.ghStep1", {
    host,
    cmd: "\u0000",
  }).replace("\u0000", `<code class="mono">${esc(g.owner)}</code>`);
  return (
    `<div id="den-gh">` +
    `<ol class="den-steps" id="den-gh-steps">` +
    `<li id="den-gh-step1"${ready ? ' class="done"' : ""}><p>${step1}</p>` +
    (ready && g.ownerLogin
      ? `<p class="den-gh-owner" id="den-gh-owner">${esc(t("err.signin.ghOwner", { login: g.ownerLogin }))}</p>`
      : "") +
    `</li>` +
    `<li id="den-gh-step2"><p>${esc(t("err.signin.ghStep2"))}</p></li>` +
    `<li id="den-gh-step3"><p>${esc(t("err.signin.ghStep3"))}</p></li>` +
    `</ol>` +
    (ready
      ? `<div class="acts" style="margin-top:0">` +
        `<button type="button" class="den-btn primary" id="den-gh-start">${esc(t("err.signin.github"))}</button>` +
        `</div><div id="den-gh-flow" aria-live="polite"></div>`
      : "") +
    (!ready && g.message
      ? `<p class="den-gh-note" id="den-gh-norule">${esc(g.message)}</p>`
      : "") +
    `<p class="den-gh-note" id="den-gh-only">${esc(t("err.signin.ghOnly"))}` +
    (g.learnMore
      ? ` <a id="den-gh-learn" href="${esc(g.learnMore)}" target="_blank" rel="noopener noreferrer">${esc(t("err.signin.ghLearn"))}</a>`
      : "") +
    `</p></div>`
  );
}

function claimBlock(s, t) {
  const g = s.github;
  if (!g || g.state !== "claim" || s.localhost || s.local) return "";
  const away = !!s.methods?.foreign;
  if (away && !g.ownerGithub) return "";
  const host = s.machine || "";
  const back = location.origin + location.pathname + location.search;
  const here =
    g.attest && !away ? `${g.attest}?return=${encodeURIComponent(back)}` : "";
  const as = g.ownerGithub
    ? `<button type="button" class="den-btn primary" id="den-gh-start">${esc(t("err.signin.claimAs", { login: g.ownerGithub }))}</button>`
    : "";
  const hereBtn = here
    ? `<a class="den-btn${as ? "" : " primary"}" id="den-claim-here" href="${esc(here)}">${
        host
          ? withHost(t, "err.signin.claimHereOn", { host })
          : esc(t("err.signin.claimHere"))
      }</a>`
    : "";
  return (
    `<div id="den-gh" class="den-claim">` +
    `<h2 class="den-h" id="den-claim-title">${esc(t("err.signin.claimTitle"))}</h2>` +
    `<p class="lead" id="den-claim-lead">${esc(t("err.signin.claimLead", { name: s.name || "Den" }))}</p>` +
    (g.org && !away
      ? `<p id="den-claim-org">${withHost(
          t,
          g.ownerGithub ? "err.signin.claimOrg" : "err.signin.claimOrgOnly",
          { org: g.org, host },
        )}</p>`
      : "") +
    `<div class="acts" style="margin-top:0">` +
    as +
    hereBtn +
    `</div><div id="den-gh-flow" aria-live="polite"></div>` +
    `</div>`
  );
}

export function takeAttestCode(loc = location, hist = history) {
  const m = /(?:^#|&)den-attest=([^&]+)/.exec(loc.hash || "");
  if (!m) return "";
  try {
    hist.replaceState(null, "", loc.pathname + loc.search);
  } catch {
    /* empty */
  }
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return "";
  }
}

export const OWNER_POLL_MS = 5000;
const OWNER_WATCH_MS = 30 * 60 * 1000;

function watchOwner(root, t, s, pollMs = OWNER_POLL_MS) {
  if (s.github?.state !== "no_owner" || !root.querySelector("#den-gh")) return;
  const until = Date.now() + OWNER_WATCH_MS;
  const tick = () => {
    if (Date.now() > until || !root.querySelector("#den-gh")) return;
    fetch("/api/session", { cache: "no-store", credentials: "same-origin" })
      .then((r) => r.json().catch(() => ({})))
      .then((b) => {
        const g = b?.github;
        if (g?.state === "ready" && g.ownerLogin) {
          s.github = { ...s.github, state: "ready", ownerLogin: g.ownerLogin };
          const old = root.querySelector("#den-gh");
          if (!old) return;
          old.outerHTML = githubBlock(s, t);
          wireGithub(root, t, s);
          return;
        }
        setTimeout(tick, pollMs);
      })
      .catch(() => setTimeout(tick, pollMs));
  };
  setTimeout(tick, pollMs);
}

function wireGithub(root, t, s, attest = "") {
  const start = root.querySelector("#den-gh-start");
  const box = root.querySelector("#den-gh-flow");
  if (!box || (!start && !attest)) return;
  let timer = null;
  const show = (html) => (box.innerHTML = html);
  const fail = (text) => {
    clearTimeout(timer);
    if (start) {
      start.hidden = false;
      start.textContent = t("err.signin.githubAgain");
    }
    show(
      `<p class="den-gh-err" role="alert" style="margin-top:12px">${esc(text)}</p>`,
    );
  };
  const poll = (id) => {
    fetch(`/api/github/signin/${encodeURIComponent(id)}`, {
      cache: "no-store",
      credentials: "same-origin",
    })
      .then((r) => r.json().catch(() => ({})))
      .then((b) => {
        if (b.state === "pending") {
          timer = setTimeout(() => poll(id), 1500);
          return;
        }
        if (b.state === "ok") {
          keepApproveKey(b);
          show(
            `<p class="lead" style="margin-top:12px">${esc(t("err.signin.githubDone"))}</p>`,
          );
          goSignedIn(landingAfterSignIn(location));
          return;
        }
        fail(
          b.state === "refused" && b.error
            ? b.error
            : b.state === "refused"
              ? t("err.signin.githubRefused", {
                  login: b.login ?? "",
                  name: s.name,
                })
              : b.state === "expired"
                ? t("err.signin.githubExpired")
                : b.state === "denied"
                  ? t("err.signin.githubDenied")
                  : t("err.signin.githubFailed"),
        );
      })
      .catch(() => fail(t("err.signin.githubFailed")));
  };
  const begin = (body) => {
    clearTimeout(timer);
    const release =
      window.denShell?.holdDots?.(start) ??
      (async () => {
        if (start) start.disabled = false;
      });
    if (start) start.disabled = true;
    fetch("/api/github/signin", {
      method: "POST",
      cache: "no-store",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
      .finally(release)
      .then((r) =>
        r
          .json()
          .catch(() => ({}))
          .then((b) => [r.status, b]),
      )
      .then(([status, b]) => {
        if (start) start.disabled = false;
        if (!b.ok || !b.userCode) {
          fail(
            status === 429
              ? t("err.signin.githubBusy")
              : b.error || t("err.signin.githubFailed"),
          );
          return;
        }
        if (start) start.hidden = true;
        const here = root.querySelector("#den-claim-here");
        if (here) here.style.display = "none";
        const note = root.querySelector("#den-claim-note");
        if (note) note.style.display = "none";
        const url = b.verificationUri || "https://github.com/login/device";
        const shown = url.replace(/^https:\/\//, "");
        show(
          `<p class="lead" style="margin-top:12px">${t(
            "err.signin.githubEnter",
            {
              url: `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(shown)}</a>`,
            },
          )}</p>` +
            cmdLine("den-gh-code", b.userCode, t).replace(
              'class="den-cmd"',
              'class="den-cmd den-gh-coderow"',
            ) +
            `<div class="acts" style="margin-top:0">` +
            `<a class="den-btn primary" id="den-gh-open" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(t("err.signin.githubOpen"))}</a></div>` +
            `<p class="den-gh-wait" style="margin-top:12px">${esc(t("err.signin.githubWaiting"))}</p>`,
        );
        wireCopy(box, t);
        timer = setTimeout(() => poll(b.id), 1500);
      })
      .catch(() => {
        if (start) start.disabled = false;
        fail(t("err.signin.githubFailed"));
      });
  };
  start?.addEventListener("click", () => begin({}));
  if (attest) {
    show(
      `<p class="den-gh-wait" style="margin-top:12px">${esc(t("err.signin.claimChecking", { host: s.machine || "" }))}</p>`,
    );
    begin({ attest });
  }
}

export function wirePair(root, t, s) {
  const box = root.querySelector("#den-pair");
  if (!box) return;
  const host = s.machine || "";
  let given = s.pair && s.pair.id ? s.pair : null;
  const fromLink = !!given;
  let poll = null;
  let tick = null;
  let gen = 0;
  let mine = null;
  let askNow = null;
  const withdraw = () => {
    const id = mine;
    mine = null;
    if (!id) return Promise.resolve();
    try {
      // busy-ok: withdrawn in the background as the page goes or starts again
      return fetch(`/api/signin/code/${encodeURIComponent(id)}`, {
        method: "DELETE",
        keepalive: true,
        cache: "no-store",
        credentials: "same-origin",
      }).then(
        () => {},
        () => {},
      );
    } catch {
      return Promise.resolve();
    }
  };
  const stop = () => {
    clearTimeout(poll);
    clearTimeout(tick);
    askNow = null;
    gen++;
  };
  const beacon = (id) => {
    try {
      navigator.sendBeacon?.(
        `/api/signin/code/${encodeURIComponent(id)}/withdraw`,
      );
    } catch {
      /* empty */
    }
  };
  window.addEventListener("pagehide", () => {
    const id = mine;
    withdraw();
    if (id) beacon(id);
    stop();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && askNow) askNow();
  });
  leavePair = () => {
    stop();
    return withdraw();
  };
  window.addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
    stop();
    withdraw();
    offer();
  });
  function offer() {
    box.innerHTML =
      `<p id="den-pair-start-lead">${withHost(t, "err.signin.pairStartLead", { host, name: s.name })}</p>` +
      `<div class="acts" style="margin-top:0"><button type="button" class="den-btn primary" id="den-pair-start">${esc(t("err.signin.pairStart"))}</button></div>`;
    box.querySelector("#den-pair-start").addEventListener("click", begin);
  }
  const ended = (key) => {
    stop();
    box.innerHTML =
      `<p class="den-pair-end" role="alert" id="den-pair-ended">${withHost(t, key, { host, name: s.name })}</p>` +
      `<div class="acts" style="margin-top:0"><button type="button" class="den-btn primary" id="den-pair-new">${esc(t("err.signin.newCode"))}</button></div>`;
    box.querySelector("#den-pair-new").addEventListener("click", begin);
  };
  const failed = (b) => {
    stop();
    const key = `err.signin.code.${b?.code ?? ""}`;
    const said = b?.code ? t(key, { name: s.name }) : key;
    const why =
      said !== key ? said : t("err.signin.codeFailed", { name: s.name });
    box.innerHTML =
      `<p class="den-pair-end" role="alert" id="den-pair-failed">${esc(why)}</p>` +
      `<div class="acts" style="margin-top:0"><button type="button" class="den-btn" id="den-pair-new">${esc(t("err.retry"))}</button></div>`;
    box.querySelector("#den-pair-new").addEventListener("click", begin);
  };
  const show = (b) => {
    box.innerHTML =
      (fromLink && s.pairLead
        ? `<p class="lead" id="den-pair-lead">${withHost(t, s.pairLead, { name: s.name, host })}</p>`
        : "") +
      `<p id="den-pair-browser">${withHost(t, "err.signin.allowFrom", { name: s.name, host })}</p>` +
      `<p class="den-pair-code mono" id="den-pair-code">${esc(b.code || "")}</p>` +
      `<p>${esc(t("err.signin.step2"))}</p>` +
      `<p class="den-pair-wait" id="den-pair-status">${esc(t(fromLink ? "err.signin.pairLinkWaiting" : "err.signin.waiting"))} <span class="mono" id="den-pair-left"></span></p>`;
  };
  function begin() {
    stop();
    withdraw();
    const now = gen;
    const first = given;
    given = null;
    (first
      ? Promise.resolve({ ok: true, ...first })
      : // busy-ok: the page asks for its own code as it opens; no button
        fetch("/api/signin/code", {
          method: "POST",
          cache: "no-store",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        }).then((r) => r.json().catch(() => ({})))
    )
      .then((b) => {
        if (now !== gen) return;
        if (!b.ok || !b.id || !b.code) return failed(b);
        mine = b.id;
        try {
          sessionStorage.setItem("den-pair-mine", String(b.ref || ""));
        } catch {
          /* empty */
        }
        const deadline = Date.now() + Number(b.expiresIn ?? 600_000);
        show(b);
        const left = box.querySelector("#den-pair-left");
        const count = () => {
          if (now !== gen) return;
          const ms = deadline - Date.now();
          if (ms <= 0) return ended("err.signin.codeExpired");
          left.textContent = countdownText(ms);
          tick = setTimeout(count, Math.min(1000, ms % 1000 || 1000));
        };
        count();
        let asking = false;
        const ask = () => {
          if (asking) return;
          asking = true;
          clearTimeout(poll);
          return fetch(`/api/signin/code/${encodeURIComponent(b.id)}`, {
            cache: "no-store",
            credentials: "same-origin",
          })
            .then((r) => r.json().catch(() => ({})))
            .then((p) => {
              asking = false;
              if (now !== gen) return;
              if (p.state === "pending") {
                poll = setTimeout(ask, 1500);
                return;
              }
              if (p.state === "ok") {
                mine = null;
                keepApproveKey(p);
                stop();
                box.innerHTML = `<p class="lead" id="den-pair-in">${esc(t("err.signin.youreIn"))}</p>`;
                location.replace(landingAfterSignIn(location));
                return;
              }
              if (p.state === "gone") {
                mine = null;
                stop();
                return offer();
              }
              ended(
                p.state === "denied"
                  ? fromLink
                    ? "err.signin.pairLinkDenied"
                    : "err.signin.codeDenied"
                  : fromLink
                    ? "err.signin.pairLinkEnded"
                    : "err.signin.codeExpired",
              );
            })
            .catch(() => {
              asking = false;
              if (now === gen) poll = setTimeout(ask, 3000);
            });
        };
        askNow = ask;
        poll = setTimeout(ask, 1500);
      })
      .catch(() => {
        if (now === gen) failed();
      });
  }
  if (given) begin();
  else offer();
}

function atAddress(s, t, name) {
  if (!s.address) return "";
  const mark = "\u0000";
  const [before, after = ""] = t("err.signin.atAddress", {
    name,
    address: mark,
  }).split(mark);
  const href = `${s.address}${location.pathname}${location.search}`;
  return (
    `<p class="lead" id="den-signin-address">${esc(before)}` +
    `<a href="${esc(href)}">${esc(s.address)}</a>${esc(after)}</p>`
  );
}

export function offerBlock(s, t, name) {
  const o = s.offer;
  if (!o || !o.alias) return "";
  const why = !o.current
    ? t("err.signin.offerUnset", { name })
    : o.loopback
      ? t("err.signin.offerLoop", { name, url: o.current })
      : t("err.signin.offerWrong", { name, url: o.current });
  return (
    `<div id="den-signin-offer">` +
    `<h2 class="den-h" id="den-offer-title">${esc(t("err.signin.offerTitle", { alias: o.alias, name }))}</h2>` +
    `<p class="lead" id="den-offer-why">${esc(why)}</p>` +
    `<p class="lead" id="den-offer-how">${esc(t("err.signin.offerHow", { alias: o.alias, name }))}</p>` +
    `</div>`
  );
}

function withMarks(t, key, vars) {
  const v = { ...vars };
  const marks = {};
  for (const k of ["host", "setting", "file", "cmd", "restart"])
    if (k in v) {
      marks[k] = v[k];
      v[k] = `\u0001${k}\u0001`;
    }
  let out = esc(t(key, v));
  for (const [k, val] of Object.entries(marks))
    out = out
      .split(`\u0001${k}\u0001`)
      .join(
        k === "host"
          ? `<b>${esc(val)}</b>`
          : `<code class="mono">${esc(val)}</code>`,
      );
  return out;
}

export function methodsBlock(s, t) {
  const m = s && s.methods;
  if (!m) return "";
  const name = s.name || "Den";
  const host = s.machine || "";
  const v = {
    name,
    host,
    setting: m.setting,
    file: m.file,
    restart: m.restart,
    cmd: m.terminal,
  };
  const state = (
    ok,
    key = ok ? "err.signin.methods.ready" : "err.signin.methods.notReady",
  ) =>
    `<span class="den-method-state${ok ? " ok" : ""}">${withMarks(t, key, v)}</span>`;
  const row = (id, ok, title, status, body) =>
    `<li data-method="${id}" data-ready="${ok ? "1" : "0"}">` +
    `<div class="den-method-head"><b>${esc(title)}</b> ${status}</div>` +
    body +
    `</li>`;
  const gh = m.github === "ready";
  const github = row(
    "github",
    gh,
    t("err.signin.methods.github"),
    state(gh),
    `<p>${withMarks(
      t,
      gh
        ? "err.signin.methods.githubReady"
        : m.github === "no_client_id"
          ? "err.signin.methods.githubNoClient"
          : "err.signin.methods.githubNoOwner",
      v,
    )}</p>`,
  );
  const pair = row(
    "pair",
    m.browser,
    t("err.signin.methods.pair"),
    state(m.browser),
    `<p>${withMarks(
      t,
      m.browser
        ? "err.signin.methods.pairReady"
        : "err.signin.methods.pairNone",
      v,
    )}</p>` +
      (m.browser
        ? `<div class="acts" style="margin-top:0">${buttonHtml({
            label: t("err.signin.methods.ask"),
            href: "#den-pair",
            id: "den-signin-ask",
            size: "sm",
          })}</div>`
        : ""),
  );
  const terminal = row(
    "terminal",
    !m.remote,
    t("err.signin.methods.terminal", { host }),
    state(!m.remote, m.remote ? "err.signin.methods.hostOnly" : undefined),
    `<p>${withMarks(t, "err.signin.methods.terminalHow", v)}</p>`,
  );
  const fix = m.stuck
    ? `<p class="lead" role="alert" id="den-signin-stuck">${withMarks(t, "err.signin.methods.stuck", v)}</p>` +
      `<p id="den-signin-fix">${withMarks(
        t,
        m.github === "no_client_id"
          ? "err.signin.methods.fixClient"
          : "err.signin.methods.fixOwner",
        { ...v, cmd: (s.github && s.github.owner) || m.terminal },
      )}` +
      (m.firstRun ? ` ${withMarks(t, "err.signin.methods.fixFirst", v)}` : "") +
      `</p>`
    : "";
  const rows =
    (gh ? github : "") + (m.browser ? pair : "") + (m.remote ? "" : terminal);
  if (!rows && !fix) return "";
  return (
    `<div id="den-signin-methods">` +
    fix +
    (rows
      ? `<h2 class="den-h" id="den-methods-title">${esc(t("err.signin.methods.title", { name }))}</h2>` +
        `<ul class="den-methods">${rows}</ul>`
      : "") +
    `</div>`
  );
}

function awayPath(s, t, host) {
  return (
    `<div id="den-signin-away">` +
    `<p class="lead" id="den-signin-where">${withHost(t, "err.signin.whereAway", { name: s.name || "Den", host })}</p>` +
    cmdLine("den-signin-cmd", s.cmd, t) +
    (s.ssh?.connect
      ? `<p id="den-signin-ssh-lead">${withHost(t, "err.signin.sshFirst", { host })}</p>` +
        cmdLine("den-signin-ssh", s.ssh.connect, t)
      : "") +
    `</div>`
  );
}

let landingOverride = null;

function mountSignedOut(root, sh, d) {
  const t = sh.t;
  const s = d.signin;
  const name = s.name || "Den";
  const host = s.machine || "";
  const title = s.expired
    ? t("err.signin.expiredTitle")
    : s.scope === "terminal"
      ? t("err.signin.terminal")
      : t("err.signin.title", { name });
  document.title = document.title.replace(/Error$/, title);
  if (s.scope !== "terminal" && s.scope !== "agents")
    document.body.classList.add("den-plain");
  const facts =
    `<dl class="facts">` +
    `<dt>${esc(t("err.500.id"))}</dt><dd class="mono" id="den-err-id">${esc(d.requestId)}</dd>` +
    `</dl>`;
  const head =
    `<div class="ph"><div><h1>${esc(title)}</h1>` +
    `<div class="sub">${esc(t("err.signin.sub"))}</div></div></div>`;
  if (s.confirm) {
    root.innerHTML =
      `<div class="ph"><div><h1>${esc(t("err.signin.title", { name }))}</h1>` +
      `<div class="sub">${esc(t("err.signin.sub"))}</div></div></div>` +
      `<div class="empty" id="den-signin">` +
      `<form id="den-confirm">` +
      `<p class="lead">${withHost(t, "err.signin.confirmLead", { host })}</p>` +
      codeInputHtml({
        id: "den-confirm-code",
        name: "code",
        label: t("err.signin.codeLabel"),
        length: 8,
        groups: [4, 4],
      }) +
      `<div class="acts"><button type="submit" class="den-btn primary" id="den-confirm-go">${esc(t("err.signin.confirmGo"))}</button></div>` +
      `</form>` +
      `<p class="den-signin-why">${withHost(t, "err.signin.confirmWhy", { host })}</p>` +
      `</div>`;
    const form = root.querySelector("#den-confirm");
    const go = root.querySelector("#den-confirm-go");
    const code = wireCodeInput(form, {
      onComplete: () => form.requestSubmit(),
      words: {
        progress: t("err.signin.codeProgress"),
        checking: t("err.signin.codeChecking"),
      },
    });
    code?.focus();
    let asking = false;
    form?.addEventListener("submit", (e) => {
      e.preventDefault();
      if (asking || code.value().length < 8) return;
      asking = true;
      code.setBusy(true);
      const release = window.denShell?.holdDots?.(go) ?? (async () => {});
      go.disabled = true;
      fetch(location.pathname + location.search, {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code.value() }),
      })
        .finally(release)
        .then((r) => r.json().catch(() => ({})))
        .then((b) => {
          asking = false;
          go.disabled = false;
          code.setBusy(false);
          if (b.ok) {
            keepApproveKey(b);
            form.innerHTML = `<p class="lead" id="den-confirm-in">${esc(t("err.signin.youreIn"))}</p>`;
            goSignedIn(safeLanding(b.next, location.origin));
            return;
          }
          code.setError(
            b.code === "wrong_code"
              ? t("err.signin.confirmWrong")
              : b.code === "rate_limited"
                ? t("err.signin.confirmBusy")
                : t("err.signin.confirmGone", { host }),
          );
          if (b.code !== "wrong_code" && b.code !== "rate_limited") {
            go.disabled = true;
            code.disable(true);
          }
        })
        .catch(() => {
          asking = false;
          go.disabled = false;
          code.setBusy(false);
          code.setError(t("err.signin.confirmBusy"));
        });
    });
    return;
  }
  if (s.lead) {
    root.innerHTML =
      head +
      `<div class="empty" id="den-signin">` +
      `<p class="lead" role="alert" id="den-signin-lead">${withHost(t, s.lead, { name, host })}</p>` +
      facts +
      `</div>`;
    return;
  }
  if (s.localhost) {
    root.innerHTML =
      head +
      `<div class="empty" id="den-signin">` +
      `<p class="lead">${esc(t("err.signin.local", { host: location.host }))}</p>` +
      facts +
      `<div class="acts"><a class="den-btn primary" id="den-signin-local" href="${esc(s.localhost)}">${esc(t("err.421.open"))}</a></div></div>`;
    return;
  }
  if (
    s.local &&
    s.up &&
    s.methods &&
    !s.methods.browser &&
    !s.expired &&
    !offerBlock(s, t, name)
  ) {
    root.innerHTML =
      head +
      `<div class="empty" id="den-signin">` +
      `<p class="lead" id="den-signin-where">${esc(t("err.signin.whereLocal", { name }))}</p>` +
      `<p id="den-signin-step">${esc(t("err.signin.otherStepLocal"))}</p>` +
      cmdLine("den-signin-cmd", s.up, t) +
      facts +
      `</div>`;
    wireCopy(root, t);
    return;
  }
  const away = !!s.methods?.foreign && !s.local;
  const claim = claimBlock(s, t);
  const ghHidden =
    away && s.methods.github !== "ready" && s.github?.state === "no_owner";
  const gh =
    claim ||
    (away && s.methods.github !== "ready"
      ? ghHidden
        ? `<div id="den-gh" hidden></div>`
        : ""
      : githubBlock(s, t));
  const offer = offerBlock(s, t, name);
  if (offer) landingOverride = "/settings?q=web.url";
  root.innerHTML =
    head +
    `<div class="empty" id="den-signin">` +
    offer +
    atAddress(s, t, name) +
    (s.expired
      ? `<p class="lead" role="alert">${esc(t("err.signin.expiredLead"))}</p>`
      : "") +
    (away ? awayPath(s, t, host) : "") +
    claim +
    (away ? "" : methodsBlock(s, t)) +
    (claim || away
      ? ""
      : `<p class="lead" id="den-signin-where">${
          s.local
            ? esc(t("err.signin.whereLocal", { name }))
            : withHost(t, "err.signin.where", { name, host })
        }</p>`) +
    (claim ? "" : gh) +
    (away && !s.methods.browser
      ? ""
      : `<h2 class="den-h" id="den-pair-title">${esc(t((gh && !ghHidden) || away ? "err.signin.approveOr" : "err.signin.approve"))}</h2>` +
        `<div id="den-pair" aria-live="polite"></div>`) +
    `<p class="den-signin-why"><b>${esc(t("err.signin.whyTitle"))}</b> ${withHost(t, "err.signin.whyText", { name, host })}</p>` +
    (away
      ? ""
      : s.local && s.up
      ? `<details class="den-other" id="den-signin-other"><summary>${withCmd(t("err.signin.otherLocal", { cmd: "\u0000" }), "web up")}</summary>` +
        `<p>${esc(t("err.signin.otherStepLocal"))}</p>` +
        cmdLine("den-signin-cmd", s.up, t)
      : `<details class="den-other" id="den-signin-other"><summary>${withCmd(t("err.signin.other", { cmd: "\u0000" }), "web login --origin")}</summary>` +
        `<p>${withHost(t, "err.signin.otherStep", { host })}</p>` +
        cmdLine("den-signin-cmd", s.cmd, t)) +
    (away
      ? ""
      : (s.ssh?.login && !s.local
          ? `<p>${withHost(t, "err.signin.noTerminal", { host })}</p>` +
            cmdLine("den-signin-ssh", s.ssh.login, t)
          : "") + `</details>`) +
    facts +
    `</div>`;
  wireCopy(root, t);
  wireGithub(root, t, s, claim ? takeAttestCode() : "");
  watchOwner(root, t, s, window.__denOwnerPollMs || OWNER_POLL_MS);
  wirePair(root, t, s);
  if (s.expired) return;
  if (new URLSearchParams(location.search).get("again") === "1") return;
  let tried = false;
  try {
    tried = sessionStorage.getItem("den-signin-reload") === location.href;
    sessionStorage.removeItem("den-signin-reload");
  } catch {
    /* empty */
  }
  if (tried) return;
  fetch("/api/session", { cache: "no-store", credentials: "same-origin" })
    .then((r) => (r.ok ? r.json() : null))
    .then((b) => {
      if (!b || b.signedIn !== true) return;
      try {
        sessionStorage.setItem("den-signin-reload", location.href);
      } catch {
        /* empty */
      }
      goSignedIn(location.href);
    })
    .catch(() => {});
}

export function mountErrorPage(root) {
  const sh = window.denShell;
  const d = readData();
  if (!root || !sh || !d) return;
  const t = sh.t;
  const header = (title, sub) =>
    `<div class="ph"><div><h1>${esc(title)}</h1>` +
    `<div class="sub">${sub}</div></div></div>`;

  const LINK_REASONS = ["project", "agent", "context_scheme", "context_long"];
  if (d.code === "agent_link" && LINK_REASONS.includes(d.link?.reason)) {
    const L = d.link;
    const title = t("err.link.title");
    document.title = document.title.replace(/Error$/, title);
    const lead = t(`err.link.${L.reason}`, {
      project: L.project,
      agent: L.agent,
      max: String(L.max ?? ""),
    });
    const back =
      L.reason === "project"
        ? "/agents"
        : `/agents?project=${encodeURIComponent(L.project)}`;
    root.innerHTML =
      header(title, `<span class="mono">${esc(d.path ?? "")}</span>`) +
      `<div class="empty"><p class="lead" id="den-err-link">${esc(lead)}</p>` +
      `<dl class="facts">` +
      `<dt>${esc(t("err.500.id"))}</dt><dd class="mono" id="den-err-id">${esc(d.requestId)}</dd>` +
      `</dl><div class="acts">` +
      `<a class="den-btn primary" id="den-err-agents" href="${esc(back)}">${esc(t("err.link.agents"))}</a>` +
      `</div></div>`;
    return;
  }

  if (d.status === 404) {
    document.title = document.title.replace(/Error$/, t("err.404.title"));
    const items = pageItems(sh);
    const hit = suggestPage(d.path, items);
    const lines = [];
    if (d.plugin) {
      const name = esc(d.plugin.name || d.plugin.id);
      lines.push(
        `<p class="lead">${t(
          d.plugin.installed
            ? "err.404.pluginNoPage"
            : d.plugin.locked
              ? "err.404.pluginLocked"
              : "err.404.plugin",
          { name: `<b>${name}</b>` },
        )}</p>`,
      );
    } else lines.push(`<p class="lead">${esc(t("err.404.lead"))}</p>`);
    if (d.engine)
      lines.push(
        `<p>${esc(t("err.404.stale", { onDisk: d.engine.onDisk ?? "?", loaded: d.engine.loaded ?? "?" }))}</p>`,
      );
    if (hit)
      lines.push(
        `<p class="den-err-mean">${t("err.404.mean", {
          page: `<a href="${esc(hit.href)}">${esc(hit.label)}</a>`,
        })}</p>`,
      );
    root.innerHTML =
      header(
        t("err.404.title"),
        esc(t("err.404.sub", { path: "\u0000" })).replace(
          "\u0000",
          `<span class="mono">${esc(d.path)}</span>`,
        ),
      ) +
      `<div class="empty">${lines.join("")}` +
      `<div class="acts"><a class="den-btn primary" href="/local-dev">${esc(t("err.404.workspaces"))}</a>` +
      `<button type="button" class="den-btn" id="den-err-search">${esc(t("err.404.search"))} <kbd>⌘K</kbd></button></div>` +
      `<h2 class="sec">${esc(t("err.404.pages"))}</h2><ul class="pages">` +
      items
        .map((i) => `<li><a href="${esc(i.href)}">${esc(i.label)}</a></li>`)
        .join("") +
      `</ul></div>`;
    root.querySelector("#den-err-search")?.addEventListener("click", () => {
      document.getElementById("den-search")?.click();
    });
    return;
  }

  if (d.status === 422) {
    document.title = document.title.replace(/Error$/, t("err.422.title"));
    const issues =
      Array.isArray(d.issues) && d.issues.length
        ? d.issues
        : [{ file: "", key: "", message: d.message ?? "" }];
    const cmd = `${d.cli || "den"} validate`;
    root.innerHTML =
      header(t("err.422.title"), esc(t("err.422.sub"))) +
      `<div class="empty wide"><p class="lead">${esc(t("err.422.lead"))}</p>` +
      `<div class="tablewrap"><table class="svc" id="den-err-issues"><thead><tr>` +
      `<th>${esc(t("err.422.file"))}</th><th>${esc(t("err.422.key"))}</th><th>${esc(t("err.422.problem"))}</th>` +
      `</tr></thead><tbody>` +
      issues
        .map(
          (i) =>
            `<tr><td class="mono">${esc(i.file)}</td><td class="mono"><b>${esc(i.key)}</b></td><td>${esc(i.message)}</td></tr>`,
        )
        .join("") +
      `</tbody></table></div>` +
      `<p>${esc(t("err.422.cmd"))}</p>` +
      `<pre class="code" id="den-err-cmd">${esc(cmd)}</pre>` +
      `<dl class="facts">` +
      `<dt>${esc(t("err.500.id"))}</dt><dd class="mono" id="den-err-id">${esc(d.requestId)}</dd>` +
      `</dl><div class="acts">` +
      `<button type="button" class="den-btn primary" id="den-err-retry">${esc(t("err.422.reload"))}</button>` +
      `<a class="den-btn" href="/logs">${esc(t("err.422.logs"))}</a>` +
      `<a class="den-btn" href="/settings">${esc(t("err.422.settings"))}</a>` +
      `</div></div>`;
    root
      .querySelector("#den-err-retry")
      ?.addEventListener("click", () => location.reload());
    return;
  }

  if (d.status === 401 && d.code === "signin_required" && d.signin) {
    mountSignedOut(root, sh, d);
    return;
  }

  if (d.status === 503 && d.code === "edge_starting") {
    const title = t("err.starting.title");
    document.title = document.title.replace(/Error$/, title);
    root.innerHTML =
      header(title, `<span class="mono">${esc(d.code)}</span>`) +
      `<div class="empty"><p class="lead">${esc(t("err.starting.lead"))}</p>` +
      `<div class="acts"><button type="button" class="den-btn primary" id="den-err-retry">${esc(t("err.retry"))}</button></div></div>`;
    root
      .querySelector("#den-err-retry")
      ?.addEventListener("click", () => location.reload());
    setTimeout(() => location.reload(), 2000);
    return;
  }

  if (
    d.status === 421 ||
    d.status === 403 ||
    d.status === 401 ||
    d.status === 400
  ) {
    const title =
      d.status === 421 ? t("err.421.title") : t("err.refused.title");
    document.title = document.title.replace(/Error$/, title);
    const here =
      d.status === 421
        ? `http://localhost${location.port ? `:${location.port}` : ""}${d.path ?? "/"}`
        : null;
    root.innerHTML =
      header(title, `<span class="mono">${esc(d.code ?? "")}</span>`) +
      `<div class="empty"><p class="lead">${esc(d.status === 421 ? t("err.421.lead") : (d.message ?? ""))}</p>` +
      `<dl class="facts">` +
      `<dt>${esc(t("err.500.id"))}</dt><dd class="mono" id="den-err-id">${esc(d.requestId)}</dd>` +
      `</dl><div class="acts">` +
      (here
        ? `<a class="den-btn primary" id="den-err-local" href="${esc(here)}">${esc(t("err.421.open"))}</a>`
        : `<button type="button" class="den-btn primary" id="den-err-retry">${esc(t("err.retry"))}</button>`) +
      `</div></div>`;
    root
      .querySelector("#den-err-retry")
      ?.addEventListener("click", () => location.reload());
    return;
  }

  document.title = document.title.replace(/Error$/, t("err.500.title"));
  const what = `${d.method ?? "GET"} ${d.route ?? ""}`;
  root.innerHTML =
    header(
      t("err.500.title"),
      `<span class="mono">${esc(t("err.500.sub", { what }))}</span>`,
    ) +
    `<div class="empty"><p class="lead">${esc(t("err.500.lead"))}</p>` +
    `<dl class="facts">` +
    `<dt>${esc(t("err.500.what"))}</dt><dd class="mono">${esc(what)}</dd>` +
    `<dt>${esc(t("err.500.time"))}</dt><dd>${timeHtml(d.time, { seconds: true }) || esc(d.time ?? "")}</dd>` +
    `<dt>${esc(t("err.500.id"))}</dt><dd class="mono" id="den-err-id">${esc(d.requestId)}</dd>` +
    `<dt>${esc(t("err.500.version"))}</dt><dd class="mono">${esc(d.version ?? "unknown")}</dd>` +
    `</dl><div class="acts">` +
    `<button type="button" class="den-btn primary" id="den-err-retry">${esc(t("err.retry"))}</button>` +
    `<button type="button" class="den-btn" id="den-err-copy">${esc(t("err.copy"))}</button>` +
    `</div></div>`;
  root
    .querySelector("#den-err-retry")
    ?.addEventListener("click", () => location.reload());
  const copyBtn = root.querySelector("#den-err-copy");
  copyBtn?.addEventListener("click", () =>
    copy(detailsText(d, location.pathname), copyBtn, t),
  );
}
