import { groupHeaderHtml } from "/kit/group-header.js";

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

export function staleKind(r) {
  if (r?.kind !== "agent") return null;
  if (r.state !== "running" && r.state !== "stopping") return null;
  if (Array.isArray(r.mcpFailed) && r.mcpFailed.length) return "failed";
  const sx = r.mcpStale;
  if (sx?.account) return "account";
  if (sx?.adds?.length) return "adds";
  if (sx?.drops?.length) return "drops";
  if (sx?.den) return "den";
  return null;
}

export function toolsStale(r) {
  if (r?.kind !== "agent") return null;
  if (r.toolsRestarting) return "restarting";
  const k = staleKind(r);
  return k && r.restartQueued ? "queued" : k;
}

export function toolsRestartHtml(r, t) {
  const why = toolsStale(r);
  return why && why !== "restarting" && why !== "queued" ? toolsRestartButton(r, t) : "";
}

export function toolsRestartButton(r, t) {
  const name = esc(t("ag.mcp.restartName", { id: r.agent }));
  return `<button type="button" class="den-btn sm" data-act="tools-restart" aria-label="${name}" title="${name}">${esc(t("ag.mcp.restart"))}</button>`;
}

export const CONNECT_HREF = "/settings#agents.hub";

export function groupsOffered(read) {
  return read?.state === "ok" && Array.isArray(read.groups);
}

function httpUrl(v) {
  try {
    const u = new URL(String(v));
    return u.protocol === "https:" || u.protocol === "http:" ? String(v) : null;
  } catch {
    return null;
  }
}

const NEW_TAB = ' target="_blank" rel="noopener noreferrer"';

export function groupsLineHtml(read, t) {
  const st = read?.state;
  const line = (note, words, act = "") =>
    `<div class="agnote quiet" data-note="${note}" role="status">${esc(t(words))}${act ? ` ${act}` : ""}</div>`;
  if (st === "none")
    return line(
      "groups-hub",
      "ag.grp.noHub",
      `<a class="den-btn sm" href="${CONNECT_HREF}">${esc(t("ag.grp.connect"))}</a>`,
    );
  if (st === "unavailable") {
    const hub = httpUrl(read.hub);
    return line(
      "groups-plan",
      "ag.grp.notInPlan",
      hub
        ? `<a class="den-btn sm" href="${esc(hub)}"${NEW_TAB}>${esc(t("ag.grp.openHub"))}</a>`
        : "",
    );
  }
  if (st === "refused") return line("groups-guest", "ag.grp.guest");
  if (st === "rejected" || st === "unreachable")
    return line(
      "groups-unreachable",
      "ag.grp.unreachable",
      `<button type="button" class="den-btn sm" data-act="groups-retry">${esc(t("ag.grp.retry"))}</button>`,
    );
  return "";
}

export function viewSwitchHtml(read, by, t) {
  const offered = groupsOffered(read);
  const shown = by === "group" && !offered ? "need" : by;
  const b = (k) =>
    `<button type="button" class="den-tab" data-by="${k}" aria-pressed="${shown === k}">${esc(t(`ag.by.${k}`))}</button>`;
  return (
    `<div class="den-tabs agby" data-den-tabs="switch" data-size="auto"><div class="den-tabs-row" role="group" aria-label="${esc(t("ag.by.label"))}" data-by-switch>` +
    b("need") +
    b("project") +
    b("mine") +
    (offered ? b("group") : "") +
    `</div></div>`
  );
}

export function byGroupSections(rows, groups) {
  const inSome = new Set();
  const out = (groups ?? []).map((g) => {
    const ids = (g.members ?? [])
      .filter((m) => m.kind === "agent" && m.agentId && m.here)
      .map((m) => m.agentId);
    const lead =
      g.lead?.kind === "agent" && g.lead.here ? g.lead.agentId : undefined;
    const order = lead ? [lead, ...ids.filter((x) => x !== lead)] : ids;
    const mine = [];
    for (const id of order) {
      const r = rows.find((x) => x.kind === "agent" && x.agent === id);
      if (r && !mine.includes(r)) {
        mine.push(r);
        inSome.add(r);
      }
    }
    return { group: g, rows: mine };
  });
  return { groups: out, none: rows.filter((r) => !inSome.has(r)) };
}

export function groupsViewHtml(
  rows,
  groups,
  { t, rowHtml, groupsUrl, order = (xs) => xs, otherOpen = false },
) {
  const raw = byGroupSections(rows, groups);
  const s = {
    groups: raw.groups.map((g) => ({ ...g, rows: order(g.rows) })),
    none: order(raw.none),
  };
  const open = httpUrl(groupsUrl);
  const head = s.groups.length
    ? ""
    : `<div class="agnote" data-note="no-groups" role="status">${esc(t("ag.grp.noGroups"))}` +
      (open
        ? ` <a class="den-btn sm" href="${esc(open)}"${NEW_TAB}>${esc(t("ag.grp.openGroups"))}</a>`
        : "") +
      `</div>`;
  const groupHtml = ({ group: g, rows: mine }) =>
    `<div class="wsg agg" data-group="${esc(g.slug)}">` +
    groupHeaderHtml({
      name: g.name,
      slug: g.slug,
      href: g.open,
      openLabel: t("ag.grp.open", { group: g.name }),
      lead: g.lead ? t("ag.grp.lead", { name: g.lead.name }) : null,
      count: mine.length,
      action: g.compose
        ? {
            label: t("ag.grp.message"),
            href: g.compose,
            name: t("ag.grp.messageName", { group: g.name }),
          }
        : null,
    }) +
    (mine.length
      ? mine.map((r) => rowHtml(r)).join("")
      : `<div class="none">${esc(t("ag.grp.empty"))}</div>`) +
    `</div>`;
  const body = s.groups.filter((g) => g.rows.length).map(groupHtml).join("");
  const foreign = s.groups.filter((g) => !g.rows.length);
  const other = foreign.length
    ? `<details data-groups-other${otherOpen ? " open" : ""}><summary>${esc(t("ag.grp.other", { n: foreign.length }))}</summary>` +
      foreign.map(groupHtml).join("") +
      `</details>`
    : "";
  const rest = s.none.length
    ? `<div class="wsg agg" data-group-none><div class="wsh"><span>${esc(t("ag.grp.notIn"))}</span><span>${esc(s.none.length)}</span></div>` +
      s.none.map((r) => rowHtml(r)).join("") +
      `</div>`
    : "";
  return head + body + other + rest;
}
