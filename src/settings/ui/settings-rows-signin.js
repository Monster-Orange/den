import { L } from "./settings-common.js";
import { escR } from "./settings-ui-runtimes.js";

const signInHref = () =>
  "/signin?again=1&next=" +
  encodeURIComponent(location.pathname + location.search + location.hash);
const signedInNow = () =>
  fetch("/api/session", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((b) => b?.signedIn === true)
    .catch(() => false);
const holdOf = (btn) => window.denShell?.holdDots?.(btn) ?? (async () => {});
const signOut = (ctx, btn) => {
  const release = holdOf(btn);
  return ctx.shell.api("POST", "/api/session/logout", {}).catch(async (err) => {
    await release();
    throw err;
  });
};
const sudoStatus = () =>
  fetch("/api/sudo-password/status", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
const forgetSudo = (ctx, btn) => {
  const release = holdOf(btn);
  return ctx.shell
    .api("POST", "/api/sudo-password/forget", {})
    .finally(release);
};
function sudoWhere(st) {
  const saved = st?.saved;
  return saved === "vault"
    ? L("set.ui.savedIn", "Saved in {vault}", {
        vault: st.vault?.label || L("set.ui.theVault", "the vault"),
      })
    : saved === "session"
      ? L("set.ui.savedMemory", "Held in memory until Den restarts")
      : L("set.ui.notSaved", "Not saved");
}

export const SIGNIN_ROWS = [
  {
    id: "cli.signin",
    category: "cli",
    label: "Browser sign-in",
    description:
      "Every browser signs in once, on this machine too, and stays signed in. Here, __DEN_CLI__ web up opens a one-time sign-in link; a browser that isn't signed in can look but change nothing. From another machine: Sign in with GitHub, or a one-time link (__DEN_CLI__ web login). Settings › Access lists the signed-in browsers.",
    keywords: ["sign in", "sign out", "login", "logout", "session", "browser"],
    scope: "user",
    shell: async (ctx, row) => {
      const signedIn = await signedInNow();
      return {
        kind: "action",
        id: row.id,
        label: row.label,
        help: row.description,
        status: signedIn
          ? L("set.ui.signedIn", "Signed in")
          : L("set.ui.notSignedIn", "Not signed in"),
        buttons: [
          signedIn
            ? {
                label: L("set.ui.signOut", "Sign out"),
                action: `${row.id}|signout`,
              }
            : {
                label: L("set.ui.signIn", "Sign in"),
                primary: true,
                action: `${row.id}|signin`,
              },
        ],
      };
    },
    act: async (action, ctx, btn) => {
      const verb = String(action).split("|")[1];
      if (verb === "signin") {
        location.assign(signInHref());
        return false;
      }
      if (verb !== "signout") return false;
      try {
        await signOut(ctx, btn);
        return true;
      } catch {
        return false;
      }
    },
    control: {
      type: "custom",
      render(host, ctx) {
        const draw = (signedIn) => {
          host.innerHTML = signedIn
            ? `<output class="set-ro">${escR(L("set.ui.signedIn", "Signed in"))}</output> ` +
              `<button type="button" class="den-btn" id="set-signout">${escR(L("set.ui.signOut", "Sign out"))}</button>`
            : `<output class="set-ro">${escR(L("set.ui.notSignedIn", "Not signed in"))}</output> ` +
              `<button type="button" class="den-btn primary" id="set-signin">${escR(L("set.ui.signIn", "Sign in"))}</button>`;
          host
            .querySelector("#set-signin")
            ?.addEventListener("click", () => location.assign(signInHref()));
          host.querySelector("#set-signout")?.addEventListener("click", (e) => {
            signOut(ctx, e.currentTarget)
              .then(() => draw(false))
              .catch(() => null);
          });
        };
        host.innerHTML = `<button type="button" class="den-btn" style="visibility:hidden" aria-hidden="true" tabindex="-1">${escR(L("set.ui.signIn", "Sign in"))}</button>`;
        void signedInNow().then(draw);
      },
    },
    read: () => null,
  },
  {
    id: "cli.sudo",
    category: "cli",
    label: "Admin password",
    description:
      "Used only when a command Den runs needs sudo, and asked for only then. It is no sign-in: nothing else needs it.",
    keywords: ["admin", "password", "sudo", "forget", "vault", "1password"],
    scope: "user",
    shell: async (ctx, row) => {
      const st = await sudoStatus();
      return {
        kind: "action",
        id: row.id,
        label: row.label,
        help: row.description,
        status: sudoWhere(st),
        buttons: st?.saved
          ? [
              {
                label: L("set.ui.forget", "Forget"),
                action: `${row.id}|forget`,
              },
            ]
          : [],
      };
    },
    act: async (action, ctx, btn) => {
      if (String(action).split("|")[1] !== "forget") return false;
      await forgetSudo(ctx, btn).catch(() => null);
      return true;
    },
    control: {
      type: "custom",
      render(host, ctx) {
        const draw = (st) => {
          const saved = st?.saved;
          const where = sudoWhere(st);
          host.innerHTML =
            '<output class="set-ro" id="set-sudo"></output>' +
            (saved
              ? ` <button type="button" class="den-btn" id="set-sudo-forget">${escR(L("set.ui.forget", "Forget"))}</button>`
              : "");
          host.querySelector("output").textContent = where;
          host
            .querySelector("#set-sudo-forget")
            ?.addEventListener("click", (e) => {
              forgetSudo(ctx, e.currentTarget).then(load, load);
            });
        };
        const load = () => sudoStatus().then(draw);
        void load();
      },
    },
    read: () => null,
  },
];
