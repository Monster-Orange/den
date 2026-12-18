import type { Page } from "playwright";

export function tracePage(p: Page): string[] {
  const lines: string[] = [];
  const at = Date.now();
  const note = (s: string) => lines.push(`${Date.now() - at} ms ${s}`);
  p.on("requestfailed", (r) =>
    note(
      `requestfailed ${r.url().slice(0, 160)} ${r.failure()?.errorText ?? ""}`,
    ),
  );
  p.on("response", (r) => {
    if (r.status() >= 400)
      note(`response ${r.status()} ${r.url().slice(0, 160)}`);
  });
  p.on("pageerror", (x) => note(`pageerror ${x.message.slice(0, 200)}`));
  p.on("console", (m) => {
    if (m.type() === "error") note(`console error ${m.text().slice(0, 200)}`);
  });
  return lines;
}

export async function shellState(p: Page): Promise<string> {
  const state = await p
    .evaluate(
      `({
        url: location.pathname + location.search,
        ready: document.readyState,
        dock: !!document.getElementById("den-dock"),
        hasShell: !!document.body && document.body.classList.contains("den-has-shell"),
        view: document.documentElement.getAttribute("data-den-view"),
        scripts: Array.from(document.scripts)
          .map((s) => s.src.split("/").slice(-2).join("/"))
          .filter(Boolean)
          .slice(0, 30),
      })`,
    )
    .catch((x) => ({ evaluateFailed: String(x) }));
  return JSON.stringify(state);
}

export async function traceDump(p: Page, lines: string[]): Promise<string> {
  return [`shell: ${await shellState(p)}`, ...lines.slice(-60)].join("\n");
}
