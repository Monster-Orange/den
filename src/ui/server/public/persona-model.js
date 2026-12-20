const t = (key, vars) => window.denShell?.t?.(key, vars) ?? key;

export const INTENTS = ["ask", "edits", "auto", "all"];

const PREFIX_RE = /^[A-Za-z0-9][A-Za-z0-9 ._/:=@%+,-]*$/;
const PATTERN_RE = /[*?[\]^$(){}|]/;
const MAX_COMMAND_LEN = 120;

export function commandProblem(c) {
  if ([...c].length > MAX_COMMAND_LEN) return "long";
  if (PATTERN_RE.test(c)) return "pattern";
  if (!PREFIX_RE.test(c) || /\s{2,}/.test(c) || c !== c.trim())
    return "invalid";
  return null;
}

export function categoryLabel(categories, id) {
  const c = (categories ?? []).find((x) => x.id === id);
  if (!c) return id ?? "";
  return c.source === "den" ? t(`cat.${c.id}`) : c.label;
}

export function rolePreset(data, role) {
  return (data?.roles ?? []).find((r) => r.id === role)?.preset ?? [];
}

export const noHubPersonas = (ps) => !ps.some((p) => p.origin === "hub");

export const CONNECT_HUB_HREF = "/settings#agents.hub";

export const hubNoteHtml = (data, t, esc) =>
  data?.personasNote === "personas_connect_hub"
    ? `<a data-hub-link="connect" href="${CONNECT_HUB_HREF}">${esc(t("pe.connectHub"))}</a>`
    : esc(t("pe.noHub"));
