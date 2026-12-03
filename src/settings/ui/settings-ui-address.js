import { escR } from "./settings-ui-runtimes.js";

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
  const status = w?.url
    ? [
        t("addr.now", { url: w.url }),
        w.loopback ? t("addr.loopback", { url: w.url }) : "",
      ]
        .filter(Boolean)
        .join(" ")
    : t("addr.unset");
  return {
    kind: "form",
    ...base,
    action: "",
    attrs: { "data-den-act": row.id },
    status,
    rows: [
      {
        kind: "text",
        id: `${row.id}.url`,
        name: "url",
        label: t("addr.label"),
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
  };
};

renderAddress.act = async (action, ctx, el) => {
  const t = (k, v) => ctx.shell.t(k, v);
  const [, verb, ...rest] = String(action).split("|");
  const adopt = verb === "adopt";
  if (!adopt && verb !== "submit") return false;
  const url = adopt
    ? rest.join("|")
    : String(new FormData(el?.closest?.("form") ?? el).get("url") ?? "").trim();
  if (!url) throw new Error(t("addr.empty"));
  const done = adopt ? "addr.adopted" : "addr.saved";
  const r = await ctx.shell.busyAction(
    "check-address",
    (headers) =>
      ctx.shell.api(
        "POST",
        adopt ? "/api/web-url/adopt" : "/api/web-url",
        { url },
        { headers },
      ),
    {
      ...(adopt ? { button: el } : {}),
      vars: { url },
      success: (x) => t(done, { url: x?.url ?? url }),
    },
  );
  if (adopt) return r !== undefined;
  return { said: t(done, { url: r?.url ?? url }), redraw: true };
};
