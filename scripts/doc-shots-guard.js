import { orgHits } from "./org-names.js";

export function releaseVersion(version) {
  const m = /^(\d+\.\d+\.\d+)/.exec(String(version));
  if (!m) throw new Error(`doc-shots: not a semver version: ${version}`);
  return m[1];
}

export async function pageText(page) {
  return page.evaluate(() => {
    const parts = [
      document.title,
      document.body ? document.body.innerText : "",
    ];
    for (const el of document.querySelectorAll(
      "[title],[alt],[aria-label],[placeholder]",
    ))
      for (const a of ["title", "alt", "aria-label", "placeholder"]) {
        const v = el.getAttribute(a);
        if (v) parts.push(v);
      }
    for (const el of document.querySelectorAll("svg text, svg title, svg desc"))
      parts.push(el.textContent || "");
    return parts.join("\n");
  });
}

export function checkShotText(shot, text, patterns, { home } = {}) {
  const hits = orgHits(text, patterns);
  if (hits.length)
    throw new Error(
      `doc-shots: shot "${shot}" shows an org name: ${hits
        .map((h) => `pattern #${h.index} (${h.term})`)
        .join(", ")}; no image written`,
    );
  if (home && home.length > 1 && text.includes(home))
    throw new Error(
      `doc-shots: shot "${shot}" shows a path under your home directory; no image written`,
    );
}

export async function guardShot(page, shot, patterns, opts) {
  checkShotText(shot, await pageText(page), patterns, opts);
}
