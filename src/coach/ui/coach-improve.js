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

const lock = `<svg class="co-lock" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M5 7V5a3 3 0 0 1 6 0v2h1v7H4V7h1Zm1.5 0h3V5a1.5 1.5 0 0 0-3 0v2Z"/></svg>`;

function allowCell(r, lines) {
  if (r.rule)
    return `<label class="co-allow"><input type="checkbox" data-rule="${esc(r.rule)}"> ${esc(t("co.im.allow"))}</label>`;
  if (OWN_WAY.includes(r.label) && !lines) return "";
  const [note, key] = OWN_WAY.includes(r.label)
    ? ["coach-persona-line", "co.im.line"]
    : ["coach-no-allow", "co.im.noAllow"];
  return `<span class="co-muted co-noallow" data-note="${note}">${esc(t(key))}</span>`;
}

const ruleRows = (list, lines) =>
  list
    .map(
      (r) =>
        `<li class="co-rule"><span class="co-rule-name"><code>${esc(r.label)}</code> <span class="co-muted">${esc(t("co.im.times", { n: r.n }))}</span></span>${allowCell(r, lines)}</li>`,
    )
    .join("");

const readSetting = (f) =>
  `/?settings=project-agents.reads.${encodeURIComponent(f.agent)}&project=${encodeURIComponent(f.workspace)}`;

function grantBox(f, o) {
  const vars = { agent: f.agent, path: o.shown };
  return `<label class="co-grant"><input type="checkbox" data-grant="${esc(o.path)}"> <span>${esc(t(o.file ? "co.im.read.file" : "co.im.read", vars))}</span></label><a class="co-link co-grant-link" href="${esc(readSetting(f))}">${esc(t("co.im.read.link", vars))}</a>`;
}

function pathRows(f, paths) {
  const boxed = new Set();
  return paths
    .map((p) => {
      const o = (f.reads ?? []).find((x) => x.for.includes(p.path));
      const box = o && !boxed.has(o.path) ? grantBox(f, o) : "";
      if (o) boxed.add(o.path);
      return (
        `<li class="co-path"${p.hidden ? ' data-note="coach-hidden"' : ""}><code>${esc(p.path)}</code>` +
        (p.hidden
          ? `<span class="co-muted co-none">${lock}<span>${esc(t("co.im.hidden"))}</span></span>`
          : box) +
        `</li>`
      );
    })
    .join("");
}

const sec = (key) => `<h3 class="co-sec">${esc(t(key))}</h3>`;
const muted = (text) => `<p class="dk-text co-muted">${esc(text)}</p>`;

function commandsHtml(f, days) {
  const list = (f.refused ?? []).filter((r) => r.label !== "Read");
  if (!list.length) return muted(t("co.im.noCommands", { days }));
  return (
    sec("co.im.commands") +
    muted(t("co.im.days", { days })) +
    `<ul class="co-rules">${ruleRows(list, f.apply?.add)}</ul>`
  );
}

function filesHtml(f, days) {
  const read = (f.refused ?? []).find((r) => r.label === "Read");
  if (!read) return "";
  const paths = read.paths ?? [];
  const lead = paths.length ? "co.im.files.lead" : "co.im.files.none";
  return (
    sec("co.im.files") +
    muted(t(lead, { n: read.n, days })) +
    (paths.length ? `<ul class="co-rules">${pathRows(f, paths)}</ul>` : "") +
    muted(t("co.im.worktrees"))
  );
}

export function willItems(f, text, allowed) {
  if (f.kind === "subagent_opus")
    return [
      t("co.ap.change.subagent_opus", applyVars(f)),
      t("co.im.next", applyVars(f)),
    ];
  const n = String(text ?? "")
    .split("\n")
    .filter((l) => l.trim()).length;
  const vars = { ...applyVars(f), n };
  return [
    ...(n ? [t(n === 1 ? "co.ap.will.line" : "co.ap.will.lines", vars)] : []),
    ...allowed.map((rule) => t("co.ap.will.allow", { ...vars, rule })),
    ...(f.apply?.files ? [t("co.ap.will.files", vars)] : []),
  ];
}

const willList = (items) => items.map((x) => `<li>${esc(x)}</li>`).join("");

export function readWill(f, chosen) {
  return (f.reads ?? [])
    .filter((o) => chosen.includes(o.path))
    .map(
      (o) =>
        `<li class="co-warn">${esc(t("co.ap.will.read", { agent: f.agent, path: o.shown }))}</li>`,
    )
    .join("");
}

export function improveWillHtml(f) {
  return `<div class="co-will" data-will aria-live="polite"><b>${esc(t("co.ap.will"))}</b><ul>${willList(willItems(f, f.apply?.add, []))}</ul></div>`;
}

const addRows = (text) =>
  Math.max(
    3,
    text.split("\n").reduce((n, l) => n + Math.ceil(l.length / 34 || 1), 0),
  );

export function improveDialogBody(f) {
  const days = f.window?.days ?? 7;
  const denials = f.kind === "denials";
  return (
    `<p class="dk-text">${esc(t(`co.ap.change.${f.kind}`, applyVars(f)))}</p>` +
    (denials ? commandsHtml(f, days) : "") +
    (f.apply?.add
      ? `<p class="dk-text co-muted">${esc(t("co.im.lines", applyVars(f)))}</p><textarea class="co-add" data-add rows="${addRows(f.apply.add)}" maxlength="4000" aria-label="${esc(t("co.im.editLabel"))}">${esc(f.apply.add)}</textarea>`
      : "") +
    (denials ? filesHtml(f, days) : "") +
    (f.apply?.copy
      ? `<p class="dk-text co-muted">${esc(t("co.im.copy", { persona: f.persona }))}</p>`
      : "")
  );
}

export function previewAdd(add, refused, allowed, typed = false) {
  const off = new Set(
    refused
      .filter((r) => r.rule && allowed.includes(r.rule))
      .map((r) => `\`${r.label}\``),
  );
  return add
    .split("\n")
    .flatMap((line) => {
      const theirs = typed && !line.includes("stop asking");
      const list = theirs ? null : line.match(/`[^`]*`(?:, `[^`]*`)*/)?.[0];
      if (!list) return [line];
      const left = list.split(", ").filter((x) => !off.has(x));
      return left.length ? [line.replace(list, () => left.join(", "))] : [];
    })
    .join("\n");
}

export function boxText(f, current, edited, allowed) {
  const from = edited ? current : f.apply.add;
  return previewAdd(from, f.refused, allowed, edited);
}

const ticked = (d) =>
  [...d.querySelectorAll("[data-rule]:checked")].map((x) => x.dataset.rule);

export function improvedLine(i) {
  if (!i) return "";
  const vars = { when: when(i.at), was: i.was, now: i.now };
  return `<p class="co-apl" data-improved="${esc(i.moved ?? "pending")}">${esc(t(`co.im.done.${i.moved ?? "pending"}`, vars))}</p>`;
}

function waitingLine(a) {
  const paths = (a.reads ?? [])
    .filter((r) => r.state === "waiting")
    .map((r) => r.path);
  if (!paths.length) return esc(t("co.ap.waiting.line"));
  const key = a.lines ? "co.ap.waiting.reads.lines" : "co.ap.waiting.reads";
  const chips = paths.map((p) => `<code>${esc(p)}</code>`).join(", ");
  return esc(t(key, { paths: "\u0000" })).replace("\u0000", () => chips);
}

const cutNow = new Map();

const codes = (key, agent, paths) => {
  const chips = paths.map((p) => `<code>${esc(p)}</code>`).join(", ");
  return esc(t(key, { agent, paths: "\u0000" })).replace("\u0000", () => chips);
};

export function readNotes(f) {
  if (f.applied) return "";
  const note = (kind, html) =>
    `<p class="co-apl" role="status" data-note="coach-reads-${kind}">${html}</p>`;
  const cut = cutNow.get(f.id);
  const left = f.readsLeft;
  return (
    (cut?.length ? note("cut", codes("co.ap.undone.cut", f.agent, cut)) : "") +
    (left?.length
      ? note(
          "still",
          `${codes("co.ap.undone.still", f.agent, left)} <a class="co-link" href="${esc(readSetting(f))}">${esc(t("co.ap.undone.remove"))}</a>`,
        )
      : "")
  );
}

function leftLines(left, kind, label) {
  const lines = left?.[kind];
  return lines?.length
    ? `<p>${esc(t(label))}</p><pre class="co-lines" data-lines="${kind}"><code>${esc(lines.join("\n"))}</code></pre>`
    : "";
}

export function undoRefusedNote(f) {
  const at = new URLSearchParams({
    persona: f.persona,
    personaIn: f.workspace,
  });
  const code = f.applied.undoRefused;
  const link = `<a class="co-link" href="/settings?${esc(String(at))}#agents.personas">${esc(t("co.ap.openPersona", { persona: f.persona }))}</a>`;
  const head = `class="co-fail" role="alert" data-note="coach-undo-refused" data-code="${esc(code)}"`;
  if (code !== "cant_rebuild")
    return `<p ${head}>${esc(t("co.ap.undoRefused"))} ${link}</p>`;
  const left = f.applied.undoLeft;
  const lines = `${leftLines(left, "remove", "co.ap.removeThese")}${leftLines(left, "change", "co.ap.changeThis")}`;
  const todo = lines || `<p>${esc(t("co.ap.changeBack"))}</p>`;
  return `<div ${head}><p>${esc(t("co.ap.undoLost"))}</p>${todo}${link}</div>`;
}

const undoButton = (f) =>
  `<button type="button" class="co-link" data-act="coach-unapply" data-id="${esc(f.id)}">${esc(t("co.ap.undo"))}</button>`;

function waitingNote(f) {
  const a = f.applied;
  const bell = `<button type="button" class="co-link" data-act="coach-bell">${esc(t("co.ap.openBell"))}</button>`;
  const undo = a.undo ? ` · ${undoButton(f)}` : "";
  const refused = a.undoRefused ? undoRefusedNote(f) : "";
  return `<p class="co-apl">${waitingLine(a)} ${bell}${undo}</p>${refused}`;
}

export function applyParts(f, wide) {
  const p = cardParts(f, wide);
  const notes = readNotes(f);
  return notes ? { ...p, line: notes + p.line, none: false } : p;
}

function cardParts(f, wide) {
  const cls = (small) => (wide ? "co-fdis-wide" : small);
  const dismiss = `<button type="button" class="den-btn ${cls("sm co-fdis")}" data-act="coach-dismiss" data-id="${esc(f.id)}">${esc(t("co.f.dismiss"))}</button>`;
  const tell = `<button type="button" class="den-btn ${cls("sm co-ftell")}" data-act="coach-tell" data-id="${esc(f.id)}">${esc(t("co.im.tell", { agent: f.agent }))}</button>`;
  const apply = (label) =>
    `<button type="button" class="den-btn primary ${cls("sm co-fap")}" data-act="coach-improve" data-id="${esc(f.id)}">${esc(t(label))}</button>`;
  const done = improvedLine(f.improved);
  const pair = (html) => (wide ? `<div class="co-fpair">${html}</div>` : html);
  const offers = f.apply || f.reads?.length;
  if (!offers && !f.applied && f.covered)
    return {
      line: `<p class="co-apl">${esc(t(`co.ap.now.${f.kind}`, applyVars({ ...f, persona: f.covered })))}</p>${done}`,
      chip: `<span class="co-chip ok" data-apply-state="covered">${esc(t("co.ap.applied"))}</span>`,
      buttons: pair(tell + dismiss),
    };
  if (!offers && !f.applied)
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
        line: proposed + waitingNote(f),
        chip: chip("wait", "co.ap.waiting"),
        buttons: "",
      };
    case "applied":
      if (a.undo)
        return {
          line:
            proposed +
            note(`${esc(t("co.ap.done", v))} ${undoButton(f)}`) +
            (a.undoRefused ? undoRefusedNote(f) : "") +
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

export const denialsTitleKey = (n) =>
  n === 1 ? "co.pg.title.denialsOnce" : "co.pg.title.denials";

const FITTED = ["ask_wait", "msg_repeat", "repeat_ask", "trivial_ask", "relay"];

const improveTitle = (f) => {
  if (f.kind !== "denials")
    return t(`co.pg.title.${f.kind}`, { agent: f.agent });
  const n = f.evidence?.denials_per_day;
  return t(n === undefined ? "co.pg.title.denials.any" : denialsTitleKey(n), {
    agent: f.agent,
    n,
  });
};

const grants = (d) =>
  [...d.querySelectorAll("[data-grant]:checked")].map((x) => x.dataset.grant);

function redoWill(dialog, f) {
  const box = dialog.querySelector("[data-add]");
  const list = dialog.querySelector(".co-will ul");
  if (list)
    list.innerHTML =
      willList(willItems(f, box?.value, ticked(dialog))) +
      readWill(f, grants(dialog));
}

export function improveActions(c) {
  async function applyFinding(button, id, allow, add, reads) {
    cutNow.delete(id);
    const body = {
      id,
      ...(allow.length ? { allow } : {}),
      ...(add === undefined ? {} : { add }),
      ...(reads.length ? { reads } : {}),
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
    let reads = [];
    let add;
    let edited = false;
    const dialog = mountDialog(
      dialogHtml({
        id: "co-improve",
        kind: "panel",
        size: "md",
        sheet: !FITTED.includes(f.kind),
        title: improveTitle(f),
        body: improveDialogBody(f),
        foot: improveWillHtml(f),
        actions: [
          { label: t("dlg.cancel"), value: "cancel" },
          { label: t("co.ap.apply"), value: "ok", kind: "primary" },
        ],
      }),
      {
        opener: button,
        onClose: (_v, d) => {
          allow = ticked(d);
          reads = grants(d);
          add = edited ? d.querySelector("[data-add]")?.value : undefined;
        },
      },
    );
    dialog.dialog.addEventListener("input", (e) => {
      if (!e.target.matches?.("[data-add]")) return;
      edited = true;
      redoWill(dialog.dialog, f);
    });
    dialog.dialog.addEventListener("change", () => {
      const box = dialog.dialog.querySelector("[data-add]");
      if (box && f.refused) {
        const text = boxText(f, box.value, edited, ticked(dialog.dialog));
        box.value = text;
        box.hidden = !text;
      }
      redoWill(dialog.dialog, f);
    });
    if ((await dialog.closed) === "ok")
      await applyFinding(button, id, allow, add, reads);
  }

  async function unapply(button) {
    const id = button.dataset.id;
    let code = null;
    let left = null;
    let reads = null;
    const done = await c.write(
      "coach-unapply",
      "/api/coach/unapply",
      { id },
      button,
      (e) => ((code = e.code), (left = e.data)),
      (r) => (reads = r?.reads),
    );
    if (done) {
      cutNow.set(id, reads?.cut ?? []);
      if (reads?.back?.length)
        sh()?.toast?.(
          t("co.ap.undone.back", {
            agent: agentOf(id),
            paths: reads.back.join(", "),
          }),
        );
      await c.load();
      c.root()
        .querySelector(
          `[data-act="coach-improve"][data-id="${CSS.escape(id)}"]`,
        )
        ?.focus();
      return;
    }
    const applied = c.data?.()?.findings?.find((x) => x.id === id)?.applied;
    if ((code === "changed_since" || code === "cant_rebuild") && applied) {
      applied.undoRefused = code;
      applied.undoLeft = left;
      c.paint(
        `[data-finding="${CSS.escape(id)}"] [data-note="coach-undo-refused"] a`,
      );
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
