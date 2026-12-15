import { codeInputHtml, wireCodeInput } from "/kit/code-input.js";

export function mountConfirm(root, t, page) {
  const { name, host, esc, withHost, keepApproveKey, goSignedIn, safeLanding } =
    page;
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
}

export function awayPath(s, t, host, { withHost, cmdLine }) {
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

export function whyNoCode(t, b, name) {
  const key = `err.signin.code.${b?.code ?? ""}`;
  const said = b?.code ? t(key, { name }) : key;
  const why = said !== key ? said : t("err.signin.codeFailed", { name });
  return why;
}
