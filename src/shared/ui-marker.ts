export const DEN_UI_MARKER = '<meta name="den-ui" content="1">';

export function addDenUiMarker(html: string): string {
  if (html.includes(DEN_UI_MARKER)) return html;
  const head = /<head(\s[^>]*)?>/i.exec(html);
  if (!head) return DEN_UI_MARKER + html;
  const at = head.index + head[0].length;
  return html.slice(0, at) + DEN_UI_MARKER + html.slice(at);
}

export function hasDenUiMarker(html: string): boolean {
  return html.includes(DEN_UI_MARKER);
}
