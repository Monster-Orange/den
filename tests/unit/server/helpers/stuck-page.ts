import fs from "node:fs";
import path from "node:path";
import type { Page, Request } from "playwright";

const LIMIT_MS = 5_000;

const STATE = `JSON.stringify({
  address: location.href,
  ready: document.readyState,
  dialogs: [...document.querySelectorAll("dialog")].map((d) => ({ id: d.id, open: d.open })),
  panes: [...document.querySelectorAll("dialog [data-pane]:not([hidden])")].map((d) => d.dataset.pane),
  rows: document.querySelectorAll("dialog [data-entry]").length,
  focused: document.activeElement?.closest("[data-entry]")?.dataset.entry ?? document.activeElement?.tagName,
})`;

function within<T>(work: Promise<T>): Promise<T | string> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<string>((done) => {
    timer = setTimeout(() => done(`no answer in ${LIMIT_MS} ms`), LIMIT_MS);
  });
  return Promise.race([work.catch((e) => String(e)), late]).finally(() =>
    clearTimeout(timer),
  );
}

export function watchPage(p: Page, base: string) {
  const errors: string[] = [];
  const failed: string[] = [];
  const open = new Set<Request>();
  const clean = (text: string) =>
    text
      .split(base)
      .join("")
      .replace(/(https?:\/\/|\/)(localhost|127\.0\.0\.1):\d+/g, "")
      .replace(/\b(ak|csrf|token)=[\w-]+/g, "$1=…");
  const name = (r: Request) => clean(`${r.method()} ${r.url()}`);
  p.on("pageerror", (e) => errors.push(clean(e.message)));
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(clean(m.text()));
  });
  p.on("request", (r) => open.add(r));
  p.on("requestfinished", (r) => open.delete(r));
  p.on("requestfailed", (r) => {
    open.delete(r);
    failed.push(`${name(r)}: ${r.failure()?.errorText}`);
  });
  p.on("response", (r) => {
    if (r.status() >= 400) failed.push(`${name(r.request())}: ${r.status()}`);
  });
  return async function report(label: string, shots: string): Promise<void> {
    const state = clean(String(await within(p.evaluate<string>(STATE))));
    let picture = "not asked for";
    if (shots) {
      const file = path.join(shots, `${label}.png`);
      const saved = await within(
        fs.promises
          .mkdir(shots, { recursive: true })
          .then(() => p.screenshot({ path: file, timeout: LIMIT_MS }))
          .then(() => path.basename(file)),
      );
      picture = clean(String(saved));
    }
    process.stderr.write(
      [
        `page at the timeout (${label})`,
        `state: ${state}`,
        `page errors: ${JSON.stringify(errors)}`,
        `failed requests: ${JSON.stringify(failed)}`,
        `unfinished requests: ${JSON.stringify([...open].map(name))}`,
        `picture: ${picture}`,
        "",
      ].join("\n"),
    );
  };
}
