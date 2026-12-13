const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

const HANDOFF_KEPT = new Set([
  "compactions",
  "pr-merged",
  "context",
  "daily",
  "manual",
  "resume_failed",
]);

export const standingKey = (r) => `${r.workspace}/${r.agent}`;

const isStanding = (r) => r?.kind === "agent" && r.standing === true;

export const standingOffered = (rows) => (rows ?? []).some(isStanding);

export function whyKeys(r, groups) {
  const out = r.poc ? [["ag.why.poc"]] : [];
  const is = (m) =>
    m?.kind === "agent" && m.here !== false && m.agentId === r.agent;
  for (const g of groups ?? []) {
    if (is(g.lead)) out.push(["ag.why.lead", { group: g.name }]);
    else {
      const m = (g.members ?? []).find(is);
      if (m)
        out.push(
          m.role
            ? ["ag.why.member", { role: m.role }]
            : ["ag.why.inGroup", { group: g.name }],
        );
    }
  }
  return out.length ? out : [["ag.why.persona"]];
}

function historyHtml(list, t) {
  if (!list) return "";
  const items = [...list]
    .sort((a, b) => b.n - a.n)
    .map((s) => {
      const why = s.why ?? "";
      const said = why
        ? t(
            HANDOFF_KEPT.has(why)
              ? "ag.standing.endedKept"
              : "ag.standing.ended",
            { n: s.n, why: t(`ag.end.${why}`) },
          )
        : t("ag.standing.current", { n: s.n });
      return `<li data-session-n="${esc(s.n)}" data-end="${esc(why)}">${esc(said)}</li>`;
    })
    .join("");
  return `<ul class="agsh">${items}</ul>`;
}

function standingRowHtml(r, { t, rowHtml, groups, open, history }) {
  const key = standingKey(r);
  const shown = open.has(key);
  const n = r.sessionNo ?? 1;
  const why = whyKeys(r, groups)
    .map(([k, p]) => t(k, p))
    .join(", ");
  return (
    `<div class="agsr">` +
    rowHtml(r) +
    `<div class="agsm" data-sessions="${esc(n)}">` +
    (r.poc
      ? `<span class="tagx" data-poc-tag>${esc(t("ag.standing.poc"))}</span>`
      : "") +
    `<span>${esc(why)}</span>` +
    `<button type="button" class="lnk" data-act="standing-history" data-key="${esc(key)}" aria-expanded="${shown}">` +
    esc(t(n === 1 ? "ag.standing.session" : "ag.standing.sessions", { n })) +
    `</button></div>` +
    (shown ? historyHtml(history[key], t) : "") +
    `</div>`
  );
}

function section(name, title, count, body) {
  return (
    `<div class="wsg ags" data-standing-section="${name}">` +
    `<div class="wsh"><span>${esc(title)}</span><span>${esc(count)}</span></div>` +
    body +
    `</div>`
  );
}

export function standingViewHtml(
  rows,
  { t, rowHtml, groups, open = new Set(), history = {}, order = (xs) => xs },
) {
  const standing = order(rows.filter(isStanding)).sort(
    (a, b) => Number(!!b.poc) - Number(!!a.poc),
  );
  const workers = order(rows.filter((r) => !isStanding(r)));
  const opts = { t, rowHtml, groups, open, history };
  return (
    section(
      "standing",
      t("ag.standing.title"),
      standing.length,
      standing.map((r) => standingRowHtml(r, opts)).join(""),
    ) +
    (workers.length
      ? section(
          "workers",
          t("ag.standing.workers"),
          workers.length,
          workers.map((r) => rowHtml(r)).join(""),
        )
      : "")
  );
}
