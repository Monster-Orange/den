import { formatTime } from "/kit/time.js";

const t = (key, vars) => globalThis.window?.denShell?.t?.(key, vars) ?? key;

function esc(v) {
  return String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}

export function envName(env) {
  const k = {
    local: "v.env_local",
    staging: "v.env_staging",
    production: "v.env_prod",
  }[env];
  return k ? t(k) : String(env);
}

const ANSWER = {
  failed: { word: "v.v_notready", tone: "bad" },
  nothing: { word: "v.v_nothing", tone: "neutral" },
  notrun: { word: "v.v_notrun", tone: "neutral" },
  partly: { word: "v.v_partly", tone: "warn" },
  ready: { word: "v.v_ready", tone: "ok" },
};
const RANK = Object.keys(ANSWER);

export function worstFirst(envs) {
  return [...(envs ?? [])]
    .map((e, i) => ({ e, i }))
    .sort(
      (a, b) =>
        RANK.indexOf(a.e.answer) - RANK.indexOf(b.e.answer) || a.i - b.i,
    )
    .map((x) => x.e);
}

const STATE = {
  passed: { word: "v.s_passed", tone: "ok", mark: "✓" },
  failed: { word: "v.s_failed", tone: "bad", mark: "✕" },
  error: { word: "v.s_error", tone: "bad", mark: "!" },
  blocked: { word: "v.s_blocked", tone: "warn", mark: "‖" },
  none: { word: "v.s_none", tone: "neutral", mark: "–" },
  notrun: { word: "v.s_none", tone: "neutral", mark: "–" },
  off: { word: "v.s_off", tone: "neutral", mark: "·" },
};

export function stateTag(state) {
  const s = STATE[state] ?? STATE.none;
  return `<span class="vf-st vf-${s.tone}"><span class="vf-mk" aria-hidden="true">${s.mark}</span>${esc(t(s.word))}</span>`;
}

function badge(answer, word) {
  const a = ANSWER[answer] ?? ANSWER.notrun;
  return `<span class="vf-badge vf-${a.tone}" data-badge="${esc(answer)}"><span class="vf-dot" aria-hidden="true"></span>${esc(t(word ?? a.word))}</span>`;
}

function when(iso) {
  return formatTime(iso);
}

export function answerSentence(e) {
  const env = envName(e.env);
  const c = e.counts ?? {};
  switch (e.answer) {
    case "failed": {
      const f = e.failures ?? [];
      const waiting = (e.blocked ?? []).length;
      const head =
        f.length === 1
          ? t("v.a_fail1", { e: env, m: f[0].module })
          : f.length
            ? t("v.a_failn", { e: env, n: f.length })
            : t("v.a_blockedonly", { e: env, n: waiting });
      return f.length && waiting
        ? `${head} ${t("v.a_waiting", { n: waiting })}`
        : head;
    }
    case "nothing":
      return e.nothing === "nothing-ran"
        ? t("v.a_nothingran", { e: env })
        : t("v.a_nonehere", { e: env });
    case "partly":
      return t("v.a_partly", { e: env, p: c.passed ?? 0, n: c.total ?? 0 });
    case "ready":
      return t("v.a_ready", { e: env, n: c.total ?? 0 });
    default:
      return t("v.a_notrun", { e: env });
  }
}

export function metaLine(run) {
  if (!run) return "";
  const parts = [];
  const by = run.startedBy;
  if (by?.kind === "runner") return runnerMeta(run);
  if (by?.kind === "agent") parts.push(t("v.m_agent", { a: by.name ?? "" }));
  else if (by?.kind === "person") parts.push(t("v.m_person"));
  if (run.allowedBy?.kind === "person") parts.push(t("v.m_allowed"));
  else if (run.allowedBy?.kind === "den") parts.push(t("v.m_allowed_den"));
  if (run.commit)
    parts.push(t("v.m_commit", { c: String(run.commit).slice(0, 7) }));
  const at = when(run.endedAt);
  if (at) parts.push(t("v.m_when", { t: at }));
  return parts.join(" ");
}

function clock(iso) {
  return formatTime(iso, { style: "time" });
}

function runnerMeta(run) {
  const parts = [];
  if (run.commit)
    parts.push(t("v.m_commit", { c: String(run.commit).slice(0, 7) }));
  const from = run.startedAt ? when(run.startedAt) : "";
  const to = run.startedAt ? clock(run.endedAt) : when(run.endedAt);
  if (from && to) parts.push(t("v.m_ran", { a: from, b: to }));
  else if (to) parts.push(t("v.m_when", { t: to }));
  parts.push(t("v.m_runner"));
  return parts.join(" ");
}

function importedSentence(e) {
  const env = envName(e.env);
  const c = e.clauses ?? {};
  const key =
    e.answer === "failed"
      ? "v.i_fail"
      : e.answer === "ready"
        ? "v.i_pass"
        : e.answer === "nothing"
          ? "v.i_nothing"
          : null;
  if (!key || !e.run) return esc(t("v.a_notrun", { e: env }));
  const MARK = "\u0000";
  return esc(
    t(key, {
      t: MARK,
      e: env,
      a: t("v.i_np", { n: c.passed ?? 0 }),
      b: t("v.i_nm", { n: c.needsPerson ?? 0 }),
      c: t("v.i_nf", { n: (c.failed ?? 0) + (c.error ?? 0) }),
    }),
  )
    .split(MARK)
    .join(`<b>${esc(e.run.tag ?? e.run.runId)}</b>`);
}

const CLAUSE = {
  passed: { word: "v.c_passed", tone: "ok", mark: "✓" },
  failed: { word: "v.c_failed", tone: "bad", mark: "✕" },
  error: { word: "v.c_error", tone: "bad", mark: "!" },
  "needs-person": { word: "v.c_needs", tone: "warn", mark: "●" },
  "cant-run": { word: "v.c_cantrun", tone: "neutral", mark: "‖" },
};

function issueOf(check) {
  const m = /^gate\/(\d+)$/.exec(String(check ?? ""));
  return m ? t("v.i_issue", { n: m[1] }) : String(check ?? "");
}

function clauseList(kind, title, items, lede) {
  if (!items?.length) return "";
  const rows = items
    .map((x) => {
      const c = CLAUSE[x.result] ?? CLAUSE["cant-run"];
      return (
        `<li><span class="vf-mk vf-${c.tone}" aria-hidden="true">${c.mark}</span>` +
        `<span class="vf-grow">${esc(x.clause)} <span class="vf-muted">· ${esc(issueOf(x.check))}</span>` +
        (x.note ? `<br><span class="vf-muted">${esc(x.note)}</span>` : "") +
        `</span></li>`
      );
    })
    .join("");
  return (
    `<div class="vf-clist" data-part="list" data-list="${kind}"><h3>${esc(t(title, { n: items.length }))}</h3>` +
    (lede ? `<p class="vf-meta" data-part="meta">${esc(lede)}</p>` : "") +
    `<ul class="vf-rows">${rows}</ul></div>`
  );
}

function clauseCounts(c) {
  const item = (k, n, tone, word) =>
    `<li data-count="${k}"><b class="vf-${tone}">${esc(n ?? 0)}</b>${esc(t(word))}</li>`;
  return (
    `<ul class="vf-counts">` +
    item("passed", c.passed, "ok", "v.n_passed") +
    item("failed", (c.failed ?? 0) + (c.error ?? 0), "bad", "v.n_failed") +
    item("needs-person", c.needsPerson, "warn", "v.n_needs") +
    item("cant-run", c.cantRun, "neutral", "v.n_cantrun") +
    `</ul>`
  );
}

function clauseLists(e) {
  return (
    clauseList("failed", "v.i_failed_h", e.clauseFailures) +
    clauseList(
      "needs-person",
      "v.i_needs_h",
      e.needsPerson,
      t("v.i_needs_p", { e: envName(e.env) }),
    ) +
    clauseList("cant-run", "v.i_cantrun_h", e.cantRun)
  );
}

function checkId(module) {
  return String(module).replace(/[^A-Za-z0-9_-]+/g, "-");
}

function checkRows(e) {
  if (!e.gateChecks?.length) return "";
  const rows = e.gateChecks
    .map((g) => {
      const n = g.clauses.length;
      const p = g.clauses.filter((c) => c.result === "passed").length;
      const need = g.clauses.filter((c) => c.result === "needs-person").length;
      const say =
        t("v.i_chk", { p, n }) + (need ? t("v.i_chk_needs", { n: need }) : "");
      const s = STATE[g.state] ?? STATE.none;
      return (
        `<li><a class="vf-row" href="?why=${encodeURIComponent(e.env)}#${esc(checkId(g.module))}" data-why="${esc(e.env)}" data-check="${esc(g.module)}">` +
        `<span class="vf-mk vf-${s.tone}" aria-hidden="true">${s.mark}</span>` +
        `<span class="vf-grow"><code>${esc(g.module)}</code> · ${esc(say)}</span></a></li>`
      );
    })
    .join("");
  return `<div class="vf-clist"><h3>${esc(t("v.i_checks_h"))}</h3><p class="vf-meta" data-part="from">${esc(t("v.i_from"))}</p><ul class="vf-rows">${rows}</ul></div>`;
}

function importedBadge(e) {
  if (e.answer === "failed") return badge("failed", "v.i_b_failed");
  if (e.answer === "ready") return badge("ready", "v.i_b_passed");
  return badge(e.answer);
}

function importedTop(e) {
  if (!e.run)
    return `<p class="vf-say" data-part="say">${importedSentence(e)}</p>`;
  const c = e.clauses ?? {};
  return (
    `<p class="vf-say" data-part="say">${importedSentence(e)}</p>` +
    `<p class="vf-meta" data-part="meta">${esc(metaLine(e.run))} ${esc(t("v.i_sizes", { a: t("v.i_nchecks", { n: e.run.checks ?? 0 }), b: t("v.i_nclauses", { n: c.total ?? 0 }) }))}</p>` +
    clauseCounts(c)
  );
}

function importedCard(e) {
  const a = ANSWER[e.answer] ?? ANSWER.notrun;
  return (
    `<section class="vf-ans vf-${a.tone}" data-env="${esc(e.env)}" data-answer="${esc(e.answer)}" data-imported aria-label="${esc(envName(e.env))}">` +
    `<div class="vf-env"><b>${esc(envName(e.env))}</b>${importedBadge(e)}</div>` +
    importedTop(e) +
    (e.run ? clauseLists(e) + checkRows(e) : "") +
    `</section>`
  );
}

function took(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return t("v.t_ms", { n: Math.round(ms) });
  const sec = ms / 1000;
  let n = String(Math.round(sec));
  try {
    n = new Intl.NumberFormat(
      globalThis.document?.documentElement?.lang || undefined,
      { maximumFractionDigits: sec < 10 ? 1 : 0 },
    ).format(sec);
  } catch {
    /* empty */
  }
  return t("v.t_s", { n });
}

function clauseTable(e, g) {
  const rows = g.clauses
    .map((c) => {
      const r = CLAUSE[c.result] ?? CLAUSE["cant-run"];
      const tag =
        c.result === "needs-person"
          ? ` <b class="vf-warn">${esc(t("v.c_needs"))}</b>`
          : "";
      return (
        `<tr data-result="${esc(c.result)}"><td class="vf-${r.tone}" data-l="${esc(t("v.ct_result"))}"><span aria-hidden="true">${r.mark}</span> <span class="vf-sr">${esc(t(r.word))}</span></td>` +
        `<td data-l="${esc(t("v.ct_clause"))}">${esc(c.clause)}${tag}</td>` +
        `<td class="vf-muted" data-l="${esc(t("v.ct_note"))}">${esc(c.note ?? "")}</td>` +
        `<td class="vf-muted" data-l="${esc(t("v.ct_time"))}">${esc(took(c.ms))}</td></tr>`
      );
    })
    .join("");
  return (
    `<section class="vf-card vf-gate" id="${esc(checkId(g.module))}" tabindex="-1">` +
    `<div class="vf-head"><h3><code>${esc(g.module)}</code> ${esc(t("v.i_on", { t: e.run?.tag ?? e.run?.runId ?? "" }))}</h3>${stateTag(g.state)}</div>` +
    `<p class="vf-meta" data-part="from">${esc(t("v.i_from"))}</p>` +
    `<div class="vf-tablewrap"><table class="vf-checks vf-clauses"><thead><tr><th scope="col">${esc(t("v.ct_result"))}</th><th scope="col">${esc(t("v.ct_clause"))}</th><th scope="col">${esc(t("v.ct_note"))}</th><th scope="col">${esc(t("v.ct_time"))}</th></tr></thead>` +
    `<tbody>${rows}</tbody></table></div></section>`
  );
}

function importedWhy(e) {
  const back = `<p class="vf-back" data-part="back"><a href="?">${esc(t("v.back"))}</a></p>`;
  return (
    back +
    `<div class="vf-head"><div><h2 tabindex="-1">${esc(envName(e.env))}</h2></div>${importedBadge(e)}</div>` +
    `<section class="vf-ans vf-${(ANSWER[e.answer] ?? ANSWER.notrun).tone}" data-imported>${importedTop(e)}</section>` +
    (e.run
      ? `<section class="vf-card vf-why-card"${e.answer === "failed" ? ' role="alert"' : ""}>${clauseLists(e) || `<p class="vf-muted">${esc(t("v.i_allran"))}</p>`}</section>` +
        (e.gateChecks ?? []).map((g) => clauseTable(e, g)).join("")
      : "")
  );
}

function card(e) {
  if (e.imported) return importedCard(e);
  const a = ANSWER[e.answer] ?? ANSWER.notrun;
  const why =
    e.answer === "failed"
      ? `<div class="vf-btns"><a class="den-btn primary vf-why" href="?why=${encodeURIComponent(e.env)}" data-why="${esc(e.env)}">${esc(t("v.b_why"))}</a></div>`
      : "";
  return (
    `<section class="vf-ans vf-${a.tone}" data-env="${esc(e.env)}" data-answer="${esc(e.answer)}" aria-label="${esc(envName(e.env))}">` +
    `<div class="vf-env"><b>${esc(envName(e.env))}</b>${badge(e.answer)}</div>` +
    `<p class="vf-say" data-part="say">${esc(answerSentence(e))}</p>` +
    (e.run
      ? `<p class="vf-meta" data-part="meta">${esc(metaLine(e.run))}</p>`
      : "") +
    why +
    `</section>`
  );
}

function actorKind(a) {
  return a?.kind === "agent" || a?.kind === "den" || a?.kind === "runner"
    ? a.kind
    : "person";
}

function actorName(a) {
  if (a?.kind === "runner") return t("v.who_runner");
  if (a?.kind === "agent") return a.name ?? t("v.actor_agent");
  if (a?.kind === "den") return "Den";
  return t("v.who_person");
}

function avatar(a) {
  const kind = actorKind(a);
  const letter = actorName(a).trim().charAt(0).toUpperCase() || "?";
  return `<span class="vf-av vf-av-${kind}" aria-hidden="true">${esc(letter)}</span>`;
}

function feedItem(actor, text, at) {
  const kind = actorKind(actor);
  return (
    `<li>${avatar(actor)}<div class="vf-tx"><b>${esc(actorName(actor))}</b>` +
    `<span class="vf-role">${esc(t(`v.actor_${kind}`))}</span> ${esc(text)}` +
    `<small>${esc(when(at))}</small></div></li>`
  );
}

const VERDICT_WORD = {
  passed: "v.s_passed",
  failed: "v.s_failed",
  "nothing ran": "v.v_nothing",
  cancelled: "v.v_cancelled",
};

export function feedView(activity) {
  const items = [];
  for (const r of activity ?? []) {
    const env = envName(r.env);
    items.push(
      feedItem(
        { kind: "den" },
        t("v.fd_finished", {
          e: env,
          v: t(VERDICT_WORD[r.verdict] ?? "v.s_failed"),
        }),
        r.endedAt,
      ),
    );
    if (r.allowedBy)
      items.push(
        feedItem(r.allowedBy, t("v.fd_allowed", { e: env }), r.endedAt),
      );
    if (r.startedBy?.kind === "runner")
      items.push(
        feedItem(
          r.startedBy,
          t("v.fd_imported", { t: r.runId, e: env }),
          r.endedAt,
        ),
      );
    else if (r.startedBy)
      items.push(
        feedItem(
          r.startedBy,
          t("v.fd_asked", { e: env, n: r.checks ?? 0 }),
          r.startedAt ?? r.endedAt,
        ),
      );
  }
  return (
    `<aside class="vf-feed" aria-label="${esc(t("v.fd_t"))}"><h2>${esc(t("v.fd_t"))}</h2>` +
    (items.length
      ? `<ol>${items.slice(0, 12).join("")}</ol>`
      : `<p class="vf-muted">${esc(t("v.fd_none"))}</p>`) +
    `</aside>`
  );
}

function kindWord(k) {
  return t(`v.k_${k}`);
}

export function allChecks(ov, open) {
  const order = ov.envOrder ?? (ov.envs ?? []).map((e) => e.env);
  const rows = (ov.checks ?? [])
    .map(
      (c) =>
        `<tr><th scope="row"><code>${esc(c.module)}</code>` +
        (c.dependsOn?.length
          ? `<div class="vf-dep">${esc(t("v.dep_on", { l: c.dependsOn.join(", ") }))}</div>`
          : "") +
        `</th><td data-l="${esc(t("v.ac_kind"))}">${esc(kindWord(c.kind))}</td>` +
        order
          .map(
            (e) =>
              `<td data-l="${esc(envName(e))}">${stateTag(c.states?.[e])}</td>`,
          )
          .join("") +
        `</tr>`,
    )
    .join("");
  return (
    `<details class="vf-all"${open ? " open" : ""}><summary>${esc(t("v.ac_n", { n: ov.checks?.length ?? 0 }))}</summary>` +
    `<div class="vf-tablewrap"><table class="vf-checks"><thead><tr><th scope="col">${esc(t("v.ac_mod"))}</th><th scope="col">${esc(t("v.ac_kind"))}</th>` +
    order.map((e) => `<th scope="col">${esc(envName(e))}</th>`).join("") +
    `</tr></thead><tbody>${rows}</tbody></table></div></details>`
  );
}

const SNIPPET = `verify:
  modules:
    api/smoke: { kind: smoke }`;

export function emptyView() {
  return (
    `<section class="vf-ans vf-neutral" data-answer="empty"><div class="vf-env"><b>${esc(t("v.em_h"))}</b>${badge("notrun", "v.v_none")}</div>` +
    `<p class="vf-say" data-part="say">${esc(t("v.em_p"))}</p><pre class="vf-pre">${esc(SNIPPET)}</pre>` +
    `<p class="vf-meta" data-part="meta">${esc(t("v.em_where"))}</p></section>`
  );
}

function oldKinds() {
  return `<p class="vf-old">${esc(t("v.old_t"))} <a href="/test-runs">${esc(t("v.old_link"))}</a></p>`;
}

export function answerView(ov, { wide = true } = {}) {
  const head =
    `<div class="vf-head"><div><h2 tabindex="-1">${esc(t("v.ov_t"))}</h2>` +
    `<p class="vf-lede">${esc(t("v.ov_s"))}</p></div>` +
    `<a class="den-btn" href="?schedules=1" data-sched-open>${esc(t("v.sch_link"))}</a></div>`;
  if (!ov.modules && !(ov.envs ?? []).some((e) => e.imported))
    return `${head}<div class="vf-cols"><div class="vf-main">${emptyView()}${oldKinds()}</div>${feedView(ov.activity)}</div>`;
  const cards =
    (ov.importError
      ? `<p class="vf-meta" role="status" data-part="import-error">${esc(t("v.i_cfg", { e: ov.importError }))}</p>`
      : "") + worstFirst(ov.envs).map(card).join("");
  return (
    `${head}<div class="vf-cols"><div class="vf-main">${cards}${allChecks(ov, wide)}${oldKinds()}</div>` +
    `${feedView(ov.activity)}</div>`
  );
}

function reportHref(project, f) {
  return `/api/verify/runs/${encodeURIComponent(f.runId)}/report?project=${encodeURIComponent(project)}&module=${encodeURIComponent(f.module)}`;
}

export function whyView(ov, env) {
  const e = (ov.envs ?? []).find((x) => x.env === env);
  const back = `<p class="vf-back" data-part="back"><a href="?">${esc(t("v.back"))}</a></p>`;
  if (!e) return back;
  if (e.imported) return importedWhy(e);
  const fails = (e.failures ?? [])
    .map((f) => {
      const line = f.message
        ? t(f.state === "error" ? "v.why_err" : "v.why_fail", {
            m: f.module,
            x: f.message,
          })
        : t(f.state === "error" ? "v.why_errq" : "v.why_failq", {
            m: f.module,
          });
      const rep =
        f.report && f.runId
          ? `<a class="den-btn vf-report" href="${esc(reportHref(ov.project, f))}" target="_blank" rel="noopener">${esc(t("v.b_report"))}</a>`
          : `<span class="vf-muted">${esc(t("v.no_report"))}</span>`;
      return `<li><span class="vf-line">${stateTag(f.state)} ${esc(line)}</span><div class="vf-sub">${rep}</div></li>`;
    })
    .join("");
  const groups = new Map();
  for (const b of e.blocked ?? []) {
    const k = b.blockedBy || "";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(b.module);
  }
  const waits = [...groups]
    .map(
      ([by, mods]) =>
        `<li>${esc(by === "smoke" ? t("v.why_wait_smoke") : t("v.why_wait", { l: by }))}<ul>` +
        mods
          .map((m) => `<li><code>${esc(m)}</code> ${stateTag("blocked")}</li>`)
          .join("") +
        `</ul></li>`,
    )
    .join("");
  const passed = e.counts?.passed ?? 0;
  const rest = passed ? `<li>${esc(t("v.why_rest", { n: passed }))}</li>` : "";
  return (
    back +
    `<div class="vf-head"><div><h2 tabindex="-1">${esc(envName(e.env))}</h2></div>${badge(e.answer)}</div>` +
    `<p class="vf-say" data-part="say">${esc(answerSentence(e))}</p>` +
    (e.run
      ? `<p class="vf-meta" data-part="meta">${esc(metaLine(e.run))}</p>`
      : "") +
    `<section class="vf-card vf-why-card" role="alert"><h2>${esc(t("v.why_t"))}</h2><ol class="vf-why">${fails}${waits}${rest}</ol></section>`
  );
}


const DAYS = [
  "v.sch_d0",
  "v.sch_d1",
  "v.sch_d2",
  "v.sch_d3",
  "v.sch_d4",
  "v.sch_d5",
  "v.sch_d6",
];

function listOf(items) {
  try {
    const lang = globalThis.document?.documentElement?.lang || undefined;
    return new Intl.ListFormat(lang, { type: "conjunction" }).format(items);
  } catch {
    return items.join(", ");
  }
}

function cronWords(row) {
  const w = row.words ?? { kind: "raw" };
  if (w.kind === "hourly") return esc(t("v.sch_hourly"));
  if (w.kind === "daily") return esc(t("v.sch_daily", { t: w.time }));
  if (w.kind === "weekly")
    return esc(
      t("v.sch_weekly", {
        d: listOf((w.days ?? []).map((d) => t(DAYS[d] ?? "v.sch_d0"))),
        t: w.time,
      }),
    );
  return `<code>${esc(row.cron)}</code>`;
}

function windowWords(win) {
  if (!win || win === "any") return esc(t("v.sch_any"));
  if (win === "night") return esc(t("v.sch_night"));
  const m = /^(\d{2}:\d{2})-(\d{2}:\d{2})$/.exec(win);
  return m
    ? esc(t("v.sch_span", { a: m[1], b: m[2] }))
    : `<code>${esc(win)}</code>`;
}

const day = (iso) => formatTime(iso, { style: "date" });

const SCH_STATE = {
  allowed: { tone: "ok", mark: "✓", word: "v.sch_st_allowed" },
  "no-allow-needed": { tone: "ok", mark: "✓", word: "v.sch_st_free" },
  expiring: { tone: "warn", mark: "◔", word: "v.sch_st_expiring" },
  "needs-allow": { tone: "warn", mark: "‖", word: "v.sch_st_paused" },
  "plan-changed": { tone: "warn", mark: "‖", word: "v.sch_st_paused" },
  expired: { tone: "warn", mark: "‖", word: "v.sch_st_paused" },
};

function schTag(state) {
  const s = SCH_STATE[state] ?? SCH_STATE["needs-allow"];
  return `<span class="vf-st vf-${s.tone}"><span class="vf-mk" aria-hidden="true">${s.mark}</span>${esc(t(s.word))}</span>`;
}

function allowLine(row) {
  if (row.state === "no-allow-needed")
    return esc(t(row.codeOnly ? "v.sch_free_code" : "v.sch_free_local"));
  if (!row.allow) return esc(t("v.sch_needs"));
  if (row.state === "plan-changed")
    return esc(t("v.sch_lapsed", { t: day(row.allow.at) }));
  if (row.state === "expired")
    return esc(t("v.sch_expired", { t: day(row.allow.expiresAt) }));
  return esc(t("v.sch_allow_until", { t: day(row.allow.expiresAt) }));
}

export function allowBody(sv, path, id) {
  const row = (sv?.schedules ?? []).find((r) => r.id === id);
  return path === "allow" && row
    ? {
        project: sv?.project,
        id,
        hash: row.hash,
        ...(row.commits ? { commits: row.commits } : {}),
      }
    : { project: sv?.project, id };
}

const LIMIT_KEYS = {
  "production-off": [
    "v.sch_lim_prod_off",
    "schedule: { production: { enabled: true } }",
  ],
  "too-often": [
    "v.sch_lim_often",
    "schedule: { production: { min_interval: 15m } }",
  ],
  host: ["v.sch_lim_host", ""],
};

function flagOf(row) {
  if (row.limit && LIMIT_KEYS[row.limit.reason])
    return `<div class="vf-flag" role="status">${schTag("needs-allow")} ${esc(t(LIMIT_KEYS[row.limit.reason][0]))} <code>${esc(row.limit.reason === "host" ? (row.limit.hosts ?? []).join(", ") : LIMIT_KEYS[row.limit.reason][1])}</code></div>`;
  if (row.limit)
    return row.limit.reason === "commands-off"
      ? `<div class="vf-flag" role="status">${schTag("needs-allow")} ${esc(t("v.sch_lim_off"))} <code>schedule: { shared_commands: true }</code></div>`
      : `<div class="vf-flag" role="status">${schTag("needs-allow")} ${esc(t("v.sch_lim_unclear"))} <code>${esc(row.limit.why ?? "")}</code></div>`;
  if (row.state === "plan-changed")
    return `<div class="vf-flag" role="status">${schTag(row.state)} ${esc(t("v.sch_changed"))}</div>`;
  if (row.state === "needs-allow" || row.state === "expired")
    return `<div class="vf-flag" role="status">${schTag(row.state)} ${esc(t("v.sch_needs_h"))}</div>`;
  if (row.state === "expiring")
    return `<div class="vf-flag" role="status">${esc(t("v.sch_expiring", { t: when(row.allow.expiresAt) }))}</div>`;
  return "";
}

const MARK_WORD = {
  enforced: "v.sch_mk_enforced",
  "declared-read-only": "v.sch_mk_declared",
  "reads-code-only": "v.sch_mk_code",
  "declared-by-service": "v.sch_mk_service",
};

const SKIP_WORD = {
  "needs-allow": "v.sch_sk_allow",
  "plan-changed": "v.sch_sk_changed",
  expired: "v.sch_sk_expired",
  window: "v.sch_sk_window",
  busy: "v.sch_sk_busy",
  "commands-off": "v.sch_sk_cmdoff",
  "command-unclear": "v.sch_sk_unclear",
  "production-off": "v.sch_sk_prodoff",
  "too-often": "v.sch_sk_often",
  host: "v.sch_sk_host",
};

const modName = (row, id) =>
  row.modules.find((m) => m.id === id)?.name ?? id.split(":").pop();

function changeCard(row) {
  const c = row.change;
  if (!c) return "";
  const code = (id) => `<code>${esc(modName(row, id))}</code>`;
  const lines = [
    ...c.added.map((id) =>
      t("v.sch_ch_added", { m: "\u0000" }).replace("\u0000", code(id)),
    ),
    ...c.removed.map((id) =>
      t("v.sch_ch_removed", { m: "\u0000" }).replace("\u0000", code(id)),
    ),
    ...c.changed.map((id) =>
      t("v.sch_ch_cmd", { m: "\u0000" }).replace("\u0000", code(id)),
    ),
    ...c.writes.map((id) =>
      t("v.sch_ch_writes", { m: "\u0000" }).replace("\u0000", code(id)),
    ),
    ...(c.window ? [esc(t("v.sch_ch_window"))] : []),
    ...(c.cron ? [esc(t("v.sch_ch_cron"))] : []),
  ];
  return (
    `<div class="vf-card vf-sch-change"><h4>${esc(t("v.sch_ch_h"))}</h4><ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul>` +
    (row.skipped?.length
      ? `<h4>${esc(t("v.sch_missed_h"))}</h4><ul>${row.skipped
          .map(
            (k) =>
              `<li>${esc(when(k.due))} ${stateTag("none")} ${esc(t(SKIP_WORD[k.reason] ?? "v.sch_sk_allow"))}</li>`,
          )
          .join("")}</ul>`
      : "") +
    `</div>`
  );
}

function askCard(row, sv) {
  const until = new Date(
    Date.parse(sv.now) + (sv.settings?.allowExpiryMs ?? 30 * 86_400_000),
  ).toISOString();
  const title = row.name ?? row.modules.map((m) => m.name).join(", ");
  return (
    `<div class="vf-card vf-sch-ask" data-sch-card="${esc(row.id)}" role="group" aria-label="${esc(t("v.sch_ask"))}">` +
    `<p class="vf-say" data-part="say">${esc(t("v.sch_ask_t", { s: title, e: envName(row.env) }))}</p>` +
    `<p class="vf-meta" data-part="meta">${cronWords(row)} · ${esc(t("v.sch_window_h"))}: ${windowWords(row.window)}</p>` +
    (row.readOnly ? `<p class="vf-meta">${esc(t("v.sch_ro_h"))}</p>` : "") +
    `<h4>${esc(t("v.sch_does"))}</h4><ol class="vf-sch-mods">${row.modules
      .map(
        (m) =>
          `<li><code>${esc(m.name)}</code> <span class="vf-meta">${esc(t(MARK_WORD[m.mark] ?? "v.sch_mk_declared"))}</span>` +
          ` <span class="vf-st vf-${m.writes ? "warn" : "ok"}" data-part="touch">${esc(t(m.writes ? "v.sch_touch_writes" : "v.sch_touch_reads"))}</span>` +
          (m.cost ? ` <span class="vf-meta">${esc(m.cost)}</span>` : "") +
          `</li>`,
      )
      .join("")}</ol>` +
    `<p class="vf-meta">${esc(t("v.sch_ask_h", { t: day(until) }))}</p>` +
    `<div class="vf-btns"><button type="button" class="den-btn primary" data-sch-allow="${esc(row.id)}">${esc(t("v.sch_ask"))}</button>` +
    `<button type="button" class="den-btn" data-sch-decline="${esc(row.id)}">${esc(t("v.sch_decline"))}</button></div>` +
    `<p class="vf-meta">${esc(t("v.sch_decline_h"))}</p></div>`
  );
}

const ASKS = new Set(["needs-allow", "plan-changed", "expired", "expiring"]);
const FLAGGED = new Set(["needs-allow", "plan-changed", "expired"]);

function scheduleRow(row, sv, open) {
  const s = SCH_STATE[row.state] ?? SCH_STATE["needs-allow"];
  const name = row.name ?? row.modules.map((m) => m.name).join(", ");
  const env = row.codeOnly ? t("v.sch_code") : envName(row.env);
  const last = row.last
    ? `${stateTag(row.last.verdict === "passed" ? "passed" : row.last.verdict === "failed" ? "failed" : "none")} ${esc(when(row.last.at))}`
    : esc(t("v.sch_never"));
  const next =
    row.runs && row.next ? esc(when(row.next)) : esc(t("v.sch_st_paused"));
  const facts = [
    ["v.sch_when", cronWords(row)],
    ["v.sch_window_h", windowWords(row.window)],
    ["v.sch_next_h", next],
    ["v.sch_last_h", last],
  ];
  return (
    `<li class="vf-sch vf-${s.tone}" id="sch-${esc(row.id)}" tabindex="-1" data-sch="${esc(row.id)}" data-state="${esc(row.state)}">` +
    `<div class="vf-sch-h"><h3>${esc(name)}</h3><span class="vf-sch-env"><span class="vf-pill">${esc(env)}</span>` +
    (row.readOnly
      ? ` <span class="vf-pill">${esc(t("v.sch_ro"))}</span>`
      : "") +
    `</span></div>` +
    `<div class="vf-sch-mods">${row.modules.map((m) => `<code>${esc(m.name)}</code>`).join(" ")}</div>` +
    `<dl class="vf-sch-facts">${facts.map(([k, v]) => `<div><dt>${esc(t(k))}</dt><dd>${v}</dd></div>`).join("")}</dl>` +
    `<p class="vf-meta" data-part="meta">${FLAGGED.has(row.state) ? "" : `${schTag(row.state)} `}${allowLine(row)}</p>` +
    flagOf(row) +
    (row.state === "plan-changed" ? changeCard(row) : "") +
    `<div class="vf-btns">` +
    (row.needsAllow && !row.limit && ASKS.has(row.state)
      ? `<button type="button" class="den-btn${row.runs ? "" : " primary"}" data-sch-ask="${esc(row.id)}" aria-expanded="${open === row.id}">${esc(t("v.sch_ask"))}</button>`
      : "") +
    (row.allow
      ? `<button type="button" class="den-btn" data-sch-revoke="${esc(row.id)}">${esc(t("v.sch_revoke"))}</button>`
      : "") +
    (row.runs
      ? `<button type="button" class="den-btn" data-sch-run="${esc(row.id)}">${esc(t("v.sch_run"))}</button>`
      : "") +
    `<a class="den-btn" href="?why=${encodeURIComponent(row.env)}" data-why="${esc(row.env)}">${esc(t("v.sch_runs"))}</a>` +
    `</div>` +
    (open === row.id ? askCard(row, sv) : "") +
    `</li>`
  );
}

const SCH_SNIPPET = `verify:
  modules:
    web/home-speed: { kind: performance, schedule: { cron: "0 2 * * *", window: "01:00-05:00" } }`;

/**
 * S11: every schedule, or how to add one. `open`: the row whose Allow card shows.
 * @param {any} sv
 * @param {{ open?: string | null, note?: string }} [opts]
 */
export function schedulesView(sv, { open = null, note = "" } = {}) {
  const head =
    `<div class="vf-head"><div><h2 tabindex="-1">${esc(t("v.sch_t"))}</h2>` +
    `<p class="vf-lede">${esc(t("v.sch_s"))}</p></div>` +
    `<p class="vf-back" data-part="back"><a href="?">${esc(t("v.back"))}</a></p></div>`;
  const live = `<p class="vf-meta" role="status" data-part="note">${esc(note)}</p>`;
  const rows = sv.schedules ?? [];
  if (!rows.length)
    return (
      head +
      live +
      `<section class="vf-card" data-sch-empty><p class="vf-say" data-part="say">${t("v.sch_empty", { c: "\u0000" }).split("\u0000").map(esc).join("<code>schedule:</code>")}</p>` +
      `<pre class="vf-pre">${esc(SCH_SNIPPET)}</pre>` +
      `<p class="vf-meta">${esc(t("v.sch_empty_h"))}</p></section>`
    );
  return (
    head +
    live +
    `<p class="vf-meta">${esc(t("v.sch_tz", { z: sv.zone ?? "" }))}</p>` +
    `<ul class="vf-sch-list">${rows.map((r) => scheduleRow(r, sv, open)).join("")}</ul>` +
    `<p class="vf-meta">${t("v.sch_how", { a: "\u0000", b: "\u0001" })
      .split(/(\u0000|\u0001)/)
      .map((p) =>
        p === "\u0000"
          ? "<code>schedule:</code>"
          : p === "\u0001"
            ? "<code>verify:</code>"
            : esc(p),
      )
      .join("")}</p>`
  );
}

export function loadingView() {
  return (
    `<div class="vf-head"><div><h2 tabindex="-1">${esc(t("v.ov_t"))}</h2><p class="vf-lede">${esc(t("v.loading"))}</p></div></div>` +
    `<div class="vf-skel" aria-hidden="true"></div><div class="vf-skel" aria-hidden="true"></div>`
  );
}

export function errorView() {
  return (
    `<div class="vf-head"><div><h2 tabindex="-1">${esc(t("v.ov_t"))}</h2></div></div>` +
    `<div class="vf-err" role="alert"><span>${esc(t("v.err_load"))}</span> <button type="button" class="den-btn" data-retry>${esc(t("v.retry"))}</button></div>`
  );
}

export async function mountVerify(root, { fetchImpl = globalThis.fetch } = {}) {
  const narrow = () =>
    globalThis.matchMedia?.("(max-width: 700px)")?.matches ?? false;
  const params = () => new URLSearchParams(globalThis.location?.search ?? "");
  let ov = null;
  let sv = null;
  let open = null;
  let note = "";
  const getJson = async (url, init, opts) => {
    const res = await fetchImpl(url, {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(opts?.headers ?? {}),
      },
    });
    const body = await res.json();
    if (!res.ok || !body.ok) throw new Error(body.error ?? String(res.status));
    return body;
  };
  const draw = () => {
    const q = params();
    if (q.get("schedules")) {
      if (!sv) return void loadSchedules();
      root.innerHTML = schedulesView(sv, { open, note });
    } else {
      if (!ov) return void load();
      const why = q.get("why");
      root.innerHTML = why
        ? whyView(ov, why)
        : answerView(ov, { wide: !narrow() });
    }
    root.setAttribute("aria-busy", "false");
  };
  const failed = () => {
    root.innerHTML = errorView();
    root.setAttribute("aria-busy", "false");
  };
  const load = async () => {
    root.setAttribute("aria-busy", "true");
    root.innerHTML = loadingView();
    try {
      ov = await getJson("/api/verify/overview");
      draw();
    } catch {
      failed();
    }
  };
  const loadSchedules = async () => {
    root.setAttribute("aria-busy", "true");
    root.innerHTML = loadingView();
    try {
      sv = await getJson("/api/verify/schedules");
      draw();
    } catch {
      failed();
    }
  };
  const act = async (path, id, button) => {
    const run = async (headers) =>
      getJson(
        `/api/verify/schedules/${path}`,
        {
          method: "POST",
          body: JSON.stringify(allowBody(sv, path, id)),
        },
        { headers },
      );
    const busy = globalThis.window?.denShell?.busyAction;
    let done = null;
    try {
      done = busy
        ? await busy(`schedule-${path}`, run, { button })
        : await run({});
    } catch (e) {
      note = t("v.sch_err", { e: e.message });
    }
    if (done) {
      note = t(
        path === "allow"
          ? "v.sch_allowed"
          : path === "revoke"
            ? "v.sch_revoked"
            : "v.sch_started",
      );
      if (path === "allow") open = null;
    }
    try {
      sv = await getJson("/api/verify/schedules");
    } catch {
      /* empty */
    }
    draw();
    root.querySelector(`#sch-${CSS.escape(id)}`)?.focus?.();
  };
  root.addEventListener("click", (ev) => {
    const el = ev.target instanceof globalThis.Element ? ev.target : null;
    if (el?.closest("[data-retry]")) {
      void (params().get("schedules") ? loadSchedules() : load());
      return;
    }
    const b = el?.closest(
      "button[data-sch-ask], button[data-sch-allow], button[data-sch-decline], button[data-sch-run], button[data-sch-revoke]",
    );
    if (b) {
      const ask = b.getAttribute("data-sch-ask");
      if (ask !== null) {
        open = open === ask ? null : ask;
        note = "";
        draw();
        root
          .querySelector(`[data-sch-card="${CSS.escape(ask)}"] button`)
          ?.focus?.();
        return;
      }
      const decline = b.getAttribute("data-sch-decline");
      if (decline !== null) {
        open = null;
        note = t("v.sch_declined");
        draw();
        root.querySelector(`#sch-${CSS.escape(decline)}`)?.focus?.();
        return;
      }
      const allow = b.getAttribute("data-sch-allow");
      const revoke = b.getAttribute("data-sch-revoke");
      if (allow !== null) void act("allow", allow, b);
      else if (revoke !== null) void act("revoke", revoke, b);
      else void act("run", b.getAttribute("data-sch-run"), b);
      return;
    }
    const a = el?.closest("a[data-why], a[data-sched-open], .vf-back a");
    if (!a || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
    ev.preventDefault();
    globalThis.history?.pushState(null, "", a.getAttribute("href"));
    open = null;
    note = "";
    draw();
    focusTarget();
  });
  const focusTarget = () => {
    const id = decodeURIComponent(
      String(globalThis.location?.hash ?? "").slice(1),
    );
    const at = id ? globalThis.document?.getElementById(id) : null;
    if (at && root.contains(at)) {
      at.scrollIntoView?.({ block: "start" });
      at.focus?.({ preventScroll: true });
    } else root.querySelector(".vf-head h2")?.focus?.();
  };
  globalThis.addEventListener?.("popstate", draw);
  await (params().get("schedules") ? loadSchedules() : load());
  if (globalThis.location?.hash) focusTarget();
}
