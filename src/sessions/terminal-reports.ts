
/* eslint-disable no-control-regex -- terminal escape sequences, on purpose */
const REPORT = new RegExp(
  [
    "\\x1b\\[[IO]",
    "\\x1b\\[\\d+;\\d+R",
    "\\x1b\\[\\?[\\d;]*R",
    "\\x1b\\[[?>=][\\d;]*c",
    "\\x1b\\[\\?[\\d;]*\\$y",
    "\\x1b\\[[\\d;]*\\$y",
    "\\x1b\\[\\d+n",
    "\\x1b\\[[\\d;]*t",
    "\\x1bP[^\\x1b]*\\x1b\\\\",
    "\\x1b\\][^\\x07\\x1b]*(?:\\x07|\\x1b\\\\)",
  ].join("|"),
  "y",
);
/* eslint-enable no-control-regex */

export function terminalReportOnly(data: Buffer): boolean {
  const s = data.toString("latin1");
  if (!s) return false;
  let i = 0;
  while (i < s.length) {
    REPORT.lastIndex = i;
    const m = REPORT.exec(s);
    if (!m || !m[0].length) return false;
    i += m[0].length;
  }
  return true;
}
