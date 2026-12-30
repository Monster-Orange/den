const SERVER_WS = "den-server";
const COACH_HREF = "/server-agent?tab=coach";

const isDen = (r) => !!r && (r.server === true || r.workspace === SERVER_WS);

export const neverStarted = (s) =>
  s?.state === "none" && s.neverStarted === true;

const ranBefore = (s) =>
  s?.state === "none" && s.neverStarted === false && s.kept === true;

export const offersStart = (s) => neverStarted(s) || ranBefore(s);

export function splitThisDen(rows) {
  const list = rows ?? [];
  return {
    den: list.find(isDen) ?? null,
    rest: list.filter((r) => !isDen(r)),
  };
}

export function thisDenHtml({ den, status, worth, t, esc, rowHtml }) {
  const coach =
    worth > 0
      ? `<a class="lnk agcoach" data-coach-line href="${COACH_HREF}">${esc(t("ag.thisDen.coach", { n: worth }))}</a>`
      : "";
  let inner = "";
  if (den) inner = rowHtml(den) + coach;
  else if (offersStart(status))
    inner =
      `<div class="agnote" data-state="${neverStarted(status) ? "never" : "off"}" role="status"><b><span class="den-dot off hollow" data-ring aria-hidden="true"></span> <span translate="no">${esc(status.name ?? "")}</span></b>` +
      `<small>${esc(t(neverStarted(status) ? "ag.thisDen.neverState" : "ag.thisDen.offState"))}</small>` +
      `<span>${esc(t("ag.thisDen.what"))}</span>` +
      `<button type="button" class="den-btn${neverStarted(status) ? " primary" : ""} sm" data-act="start-this-den">${esc(t("ag.thisDen.start"))}</button></div>` +
      coach;
  if (!inner) return "";
  return (
    `<div class="wsg agband" data-band="this-den" role="group" aria-labelledby="agb-this-den">` +
    `<div class="wsh"><span id="agb-this-den">${esc(t("ag.band.thisDen"))}</span></div>` +
    inner +
    `</div>`
  );
}
