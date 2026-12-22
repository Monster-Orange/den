import { esc, sh, t, when } from "./coach-base.js";

const agentOf = (id) => String(id).slice(String(id).indexOf(":") + 1);

function applyVars(f) {
  const persona = f?.apply?.args?.id ?? f?.persona ?? f?.agent ?? "";
  return { persona, agent: f?.agent ?? "" };
}

function decidedWhen(a) {
  return a?.decidedAt ? when(a.decidedAt) : "";
}

const OWN_WAY = ["cd", "sleep"];

const pathRow = (p) =>
  `<span class="co-muted co-path"${p.hidden ? ' data-note="coach-hidden"' : ""}><code>${esc(p.path)}</code>` +
  (p.hidden ? ` ${esc(t("co.im.hidden"))}` : "") +
  `</span>`;

function allowCell(r) {
  if (r.rule)
    return `<label class="co-allow"><input type="checkbox" data-rule="${esc(r.rule)}"> ${esc(t("co.im.allow"))}</label>`;
  if (OWN_WAY.includes(r.label)) return "";
  return `<span class="co-muted co-noallow" data-note="coach-no-allow">${esc(t("co.im.noAllow"))}</span>`;
}

const ruleRows = (f) =>
  (f.refused ?? [])
    .map(
      (r) =>
        `<li class="co-rule"><span class="co-rule-name"><code>${esc(r.label)}</code> <span class="co-muted">${esc(t("co.im.times", { n: r.n }))}</span></span>` +
        allowCell(r) +
        (r.paths ?? []).map(pathRow).join("") +
        `</li>`,
    )
    .join("");

export function previewAdd(add, refused, allowed) {
  const off = new Set(
    refused
      .filter((r) => r.rule && allowed.includes(r.rule))
      .map((r) => `\`${r.label}\``),
  );
  return add
    .split("\n")
    .flatMap((line) => {
      const list = line.match(/`[^`]*`(?:, `[^`]*`)*/)?.[0];
      if (!list) return [line];
      const left = list.split(", ").filter((x) => !off.has(x));
      return left.length ? [line.replace(list, () => left.join(", "))] : [];
    })
    .join("\n");
}

const ticked = (d) =>
  [...d.querySelectorAll("[data-rule]:checked")].map((x) => x.dataset.rule);

export function improveDialogBody(f) {
  const rows = ruleRows(f);
  return (
    `<p class="dk-text">${esc(t(`co.ap.change.${f.kind}`, applyVars(f)))}</p>` +
    (rows
      ? `<p class="dk-text co-muted">${esc(t(f.refused.some((r) => r.rule) ? "co.im.refused" : "co.im.refused.none"))}</p><ul class="co-rules">${rows}</ul>`
      : "") +
    (f.apply?.add
      ? `<textarea class="co-add" data-add rows="6" maxlength="4000" aria-label="${esc(t("co.im.editLabel"))}">${esc(f.apply.add)}</textarea>`
      : "") +
    (f.apply?.copy
      ? `<p class="dk-text" data-note="coach-copy">${esc(t("co.im.copy"))}</p>`
      : "") +
    `<p class="dk-text co-muted">${esc(t("co.im.next", applyVars(f)))}</p>`
  );
}

export function improvedLine(i) {
  if (!i) return "";
  const vars = { when: when(i.at), was: i.was, now: i.now };
  return `<p class="co-apl" data-improved="${esc(i.moved ?? "pending")}">${esc(t(`co.im.done.${i.moved ?? "pending"}`, vars))}</p>`;
}

export function applyParts(f, wide) {
  const cls = (small) => (wide ? "co-fdis-wide" : small);
  const dismiss = `<button type="button" class="den-btn ${cls("sm co-fdis")}" data-act="coach-dismiss" data-id="${esc(f.id)}">${esc(t("co.f.dismiss"))}</button>`;
  const tell = `<button type="button" class="den-btn ${cls("sm co-ftell")}" data-act="coach-tell" data-id="${esc(f.id)}">${esc(t("co.im.tell", { agent: f.agent }))}</button>`;
  const apply = (label) =>
    `<button type="button" class="den-btn primary ${cls("sm co-fap")}" data-act="coach-improve" data-id="${esc(f.id)}">${esc(t(label))}</button>`;
  const done = improvedLine(f.improved);
  const pair = (html) => (wide ? `<div class="co-fpair">${html}</div>` : html);
  if (!f.apply && !f.applied && f.covered)
    return {
      line: `<p class="co-apl">${esc(t(`co.ap.now.${f.kind}`, applyVars({ ...f, persona: f.covered })))}</p>${done}`,
      chip: `<span class="co-chip ok" data-apply-state="covered">${esc(t("co.ap.applied"))}</span>`,
      buttons: pair(tell + dismiss),
    };
  if (!f.apply && !f.applied)
    return { line: done, none: true, chip: "", buttons: pair(tell + dismiss) };
  const v = applyVars(f);
  const proposed = `<p class="co-fchg" data-note="coach-change">${esc(t("co.ap.proposed", { change: t(`co.ap.change.${f.kind}`, v) }))}</p>`;
  const a = f.applied;
  const chip = (cls, key) =>
    `<span class="co-chip ${cls}" data-apply-state="${esc(a?.state ?? "")}">${esc(t(key))}</span>`;
  const note = (text) => `<p class="co-apl">${text}</p>`;
  const w = { by: a?.by ?? "", when: decidedWhen(a) };
  switch (a?.state) {
    case "waiting":
      return {
        line:
          proposed +
          note(
            `${esc(t("co.ap.waiting.line"))} <button type="button" class="co-link" data-act="coach-bell">${esc(t("co.ap.openBell"))}</button>`,
          ),
        chip: chip("wait", "co.ap.waiting"),
        buttons: tell,
      };
    case "applied":
      if (a.undo)
        return {
          line:
            proposed +
            note(
              `${esc(t("co.ap.done", v))} <button type="button" class="co-link" data-act="coach-unapply" data-id="${esc(f.id)}">${esc(t("co.ap.undo"))}</button>`,
            ) +
            done,
          chip: chip("ok", "co.ap.applied"),
          buttons: pair(tell + dismiss),
        };
      return {
        line:
          proposed +
          note(
            esc(
              t(a.by ? "co.ap.applied.by" : "co.ap.applied.at", {
                ...w,
                now: t(`co.ap.now.${f.kind}`, v),
              }),
            ),
          ) +
          done,
        chip: chip("ok", "co.ap.applied"),
        buttons: pair(tell + dismiss),
      };
    case "denied":
      return {
        line:
          proposed +
          note(esc(t(a.by ? "co.ap.denied.by" : "co.ap.denied.at", w))),
        chip: chip("bad", "co.ap.denied"),
        buttons: apply("co.ap.again") + pair(tell + dismiss),
      };
    case "failed":
      return {
        line:
          proposed +
          note(
            esc(
              a.reason
                ? t("co.ap.failed.line", { reason: a.reason })
                : t("co.ap.failed.none"),
            ),
          ),
        chip: chip("bad", "co.ap.failed"),
        buttons: apply("co.ap.retry") + pair(tell + dismiss),
      };
    default:
      return {
        line: proposed + done,
        chip: "",
        buttons: apply("co.im.improve") + pair(tell + dismiss),
      };
  }
}

export function improveActions(c) {
  async function applyFinding(button, id, allow, add) {
    const body = {
      id,
      ...(allow.length ? { allow } : {}),
      ...(add === undefined ? {} : { add }),
    };
    if (await c.write("coach-apply", "/api/coach/apply", body, button)) {
      c.failed(null);
      await c.load();
      c.root()
        .querySelector(
          `tr[data-id="${CSS.escape(id)}"] [data-act="coach-unapply"]`,
        )
        ?.focus();
      return;
    }
    c.failed(id);
    c.paint(`[data-act="coach-improve"][data-id="${CSS.escape(id)}"]`);
  }

  async function improve(button) {
    const id = button.dataset.id;
    const f = (c.data()?.findings ?? []).find((x) => x.id === id);
    if (!f) return;
    const { dialogHtml, mountDialog } =
      await import("/page-kit/ui/dialog-den.js");
    let allow = [];
    let add;
    let edited = false;
    const dialog = mountDialog(
      dialogHtml({
        id: "co-improve",
        title: c.title(f),
        body: improveDialogBody(f),
        actions: [
          { label: t("dlg.cancel"), value: "cancel" },
          { label: t("co.ap.apply"), value: "ok", kind: "primary" },
        ],
      }),
      {
        opener: button,
        onClose: (_v, d) => {
          allow = ticked(d);
          add = edited ? d.querySelector("[data-add]")?.value : undefined;
        },
      },
    );
    dialog.dialog.addEventListener("input", (e) => {
      if (e.target.matches?.("[data-add]")) edited = true;
    });
    dialog.dialog.addEventListener("change", () => {
      const box = dialog.dialog.querySelector("[data-add]");
      if (!box || !f.refused || edited) return;
      const text = previewAdd(f.apply.add, f.refused, ticked(dialog.dialog));
      box.value = text;
      box.hidden = !text;
    });
    if ((await dialog.closed) === "ok")
      await applyFinding(button, id, allow, add);
  }

  async function unapply(button) {
    const id = button.dataset.id;
    if (await c.write("coach-unapply", "/api/coach/unapply", { id }, button)) {
      await c.load();
      c.root()
        .querySelector(
          `[data-act="coach-improve"][data-id="${CSS.escape(id)}"]`,
        )
        ?.focus();
      return;
    }
    sh()?.errorToast?.(t("co.ap.undoFail"));
  }

  async function tellAgent(button) {
    const id = button.dataset.id;
    const agent = agentOf(id);
    if (await c.write("coach-tell", "/api/coach/tell", { id }, button))
      sh().toast?.(t("co.im.told", { agent }));
    else sh()?.errorToast?.(t("co.im.tellFail", { agent }));
    await c.load?.();
  }

  return { improve, tellAgent, unapply };
}
