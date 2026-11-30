import * as fs from "fs";
import * as path from "path";
import {
  KIT_FILES,
  KIT_SHELL_SCRIPT,
  kitPage,
  kitShellScript,
} from "../../../../src/ui/server/ui-assets.js";

export { kitPage };

const KIT = path.join(process.cwd(), "packages", "den-ui", "src");

export function kitAsset(
  pathname: string,
  pseudo = "",
): { contentType: string; body: string } | null {
  const table = pseudo ? kitPseudoTable() : null;
  const extraJs = table
    ? `\nwindow.DenUIShell.addStrings(${JSON.stringify(pseudo)}, ${JSON.stringify(table)});\n`
    : "";
  if (
    pathname === KIT_SHELL_SCRIPT ||
    pathname.startsWith(KIT_SHELL_SCRIPT + "?")
  )
    return {
      contentType: "text/javascript; charset=utf-8",
      body: (kitShellScript(process.cwd()) ?? "") + extraJs,
    };
  const m = /^\/kit\/([\w./-]+)$/.exec(pathname);
  if (!m || !KIT_FILES.includes(m[1])) return null;
  const f = m[1];
  return {
    contentType: f.endsWith(".css")
      ? "text/css; charset=utf-8"
      : "text/javascript; charset=utf-8",
    body:
      fs.readFileSync(path.join(KIT, f), "utf-8") +
      (table && f === "strings.js"
        ? `\naddStrings(${JSON.stringify(pseudo)}, ${JSON.stringify(table)});\n`
        : ""),
  };
}

export function kitPseudoTable(): Record<string, string> {
  const src = fs.readFileSync(path.join(KIT, "strings.js"), "utf-8");
  const en = new Function(
    src
      .slice(
        src.indexOf("export const en = "),
        src.indexOf("export const es = "),
      )
      .replace("export const en = ", "return "),
  )() as Record<string, string>;
  return Object.fromEntries(Object.entries(en).map(([k, v]) => [k, `⟦${v}⟧`]));
}

export function kitPseudo(lang: string): string {
  return `\nwindow.DenUIShell.addStrings(${JSON.stringify(lang)}, ${JSON.stringify(kitPseudoTable())});\n`;
}
