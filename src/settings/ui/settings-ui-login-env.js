import { L } from "./settings-common.js";

export function drawLoginEnvRead(host, ctx) {
  host.innerHTML = `<button type="button" class="den-btn sm" data-login-env-read></button> <output class="set-ro" data-login-env-code></output>`;
  const button = host.querySelector("[data-login-env-read]");
  const out = host.querySelector("[data-login-env-code]");
  button.textContent = L("loginEnv.read", "Read it again");
  button.addEventListener("click", async () => {
    const r = await ctx.shell.busyAction(
      "save",
      (headers) =>
        ctx.shell.api("POST", "/api/login-env/read", {}, { headers }),
      { button },
    );
    if (r === undefined) return;
    out.dataset.loginEnvCode = r?.code ?? "";
    out.textContent =
      r?.code === "login_env_loaded"
        ? L("loginEnv.ok", "Read.")
        : r?.code === "login_env_off"
          ? L("loginEnv.off", "Off.")
          : L("loginEnv.failed", "Not read. Doctor says why.");
  });
}

drawLoginEnvRead.shell = (_ctx, row) => ({
  kind: "action",
  id: row.id,
  label: row.label,
  help: row.description,
  buttons: [
    { label: L("loginEnv.read", "Read it again"), action: `${row.id}|read` },
  ],
});

drawLoginEnvRead.act = async (action, ctx, button) => {
  if (action !== "server.login_env_read|read") return false;
  const r = await ctx.shell.busyAction(
    "save",
    (headers) => ctx.shell.api("POST", "/api/login-env/read", {}, { headers }),
    { button },
  );
  if (r === undefined) return false;
  if (r?.code !== "login_env_loaded" && r?.code !== "login_env_off")
    throw new Error(L("loginEnv.failed", "Not read. Doctor says why."));
  return true;
};
