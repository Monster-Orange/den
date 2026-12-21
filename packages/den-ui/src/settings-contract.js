import { saveErrorHtml, settingsShellProblems, SHELL_KINDS } from "./settings-shell.js";

const SHELL = "[data-dn-shell]";
const ROWS = `${SHELL} .dn-side a.dn-row[data-pane]`;

const settle = (page) =>
  page.waitForFunction(
    (sel) => {
      const d = document.querySelector(sel);
      const b = d?.querySelector(".dn-pane:not([hidden]) .dn-pane-body");
      return !!b && !b.hasAttribute("aria-busy") && !b.hasAttribute("data-dn-load") && !b.querySelector("[data-dn-lazy]");
    },
    SHELL,
    { timeout: 10000 },
  );

const retryProblems = (page) =>
  page.evaluate(
    ({ sel, html }) => {
      const pane = document.querySelector(sel)?.querySelector(".dn-pane:not([hidden])");
      const row = pane?.querySelector('.dn-pane-body [data-dn-row="toggle"], .dn-pane-body [data-dn-row="toggles"], .dn-pane-body [data-dn-row="text"], .dn-pane-body [data-dn-row="picker"]');
      if (!row) return [];
      const t = document.createElement("template");
      t.innerHTML = html;
      const line = t.content.firstElementChild;
      row.append(line);
      const h = Math.round(line.querySelector("button").getBoundingClientRect().height);
      line.remove();
      return h < 44 ? [`pane "${pane.dataset.pane}" at ${innerWidth}px: Try again after a failed save is ${h}px tall, under 44`] : [];
    },
    { sel: SHELL, html: saveErrorHtml("en", "Not saved.") },
  );

const sizeProblems = (page, width) =>
  page.evaluate(
    ({ sel, narrow }) => {
      const out = [];
      const shell = document.querySelector(sel);
      const pane = shell?.querySelector(".dn-pane:not([hidden])");
      const id = pane?.dataset.pane;
      const seen = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
      };
      const min = narrow ? 44 : 0;
      for (const b of pane?.querySelectorAll(".dn-pane-body .den-btn, .dn-pane-body .dn-k-mv, .dn-pane-body .dn-k-sw-o") ?? []) {
        if (!seen(b) || b.closest(".dn-k-mp-pop[hidden], [hidden]")) continue;
        const h = Math.round(b.getBoundingClientRect().height);
        const inList = !!b.closest(".den-lrow");
        if (narrow && h < min) out.push(`pane "${id}" at ${innerWidth}px: "${b.textContent.trim() || b.getAttribute("aria-label") || b.className}" is ${h}px tall, under 44`);
        if (!narrow && !inList && !b.matches(".dn-k-mv, .dn-k-sw-o, .dn-k-retry") && b.closest(".dn-k-act") && h < 32)
          out.push(`pane "${id}" at ${innerWidth}px: "${b.textContent.trim()}" is ${h}px tall, under 32`);
      }
      for (const a of pane?.querySelectorAll('.dn-pane-body [role="alert"]') ?? [])
        if (seen(a) && a.textContent.trim()) out.push(`pane "${id}": an error shows on arrival: "${a.textContent.trim().slice(0, 120)}"`);
      if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`pane "${id}" at ${innerWidth}px: the page scrolls sideways`);
      const back = pane?.querySelector(".dn-back");
      if (narrow && back && seen(back) && Math.round(back.getBoundingClientRect().height) < 44) out.push(`pane "${id}" at ${innerWidth}px: ← back is under 44px`);
      return out;
    },
    { sel: SHELL, narrow: width < 480 },
  );

const fitProblems = (page, width) =>
  page.evaluate(
    ({ sel, narrow }) => {
      const out = [];
      const shell = document.querySelector(sel);
      const pane = shell?.querySelector(".dn-pane:not([hidden])");
      const id = pane?.dataset.pane;
      if (shell?.matches("dialog") && !shell.querySelector("[data-dk-start] :is(button, a)")) out.push(`at ${innerWidth}px: the pop-up's footer has no Report`);
      const FIELD = 'input:is([type="text"], [type="number"], [type="email"], [type="url"], [type="search"], [type="password"], :not([type])), select, textarea';
      const SKIP = ".den-lrow, .dn-k-mp, .dn-k-seg, .dn-k-tg, .dn-k-ask, .dn-k-grid, .dn-search, [hidden]";
      const box = (el) => el.getBoundingClientRect();
      const inner = (el) => {
        const cs = getComputedStyle(el);
        return box(el).width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      };
      const nameOf = (f) => (f.labels?.[0]?.textContent ?? f.getAttribute("aria-label") ?? f.name ?? "").trim().replace(/\s+/g, " ");
      const fields = [...(pane?.querySelectorAll(`.dn-pane-body :is(${FIELD})`) ?? [])].filter((f) => !f.closest(SKIP) && box(f).width > 0);
      for (const f of fields) {
        const row = f.closest("[data-dn-row]");
        if (!row) continue;
        const fb = box(f);
        let beside = 0;
        for (let el = f; el && el !== row; el = el.parentElement) {
          const gap = parseFloat(getComputedStyle(el.parentElement).columnGap) || 0;
          for (const sib of el.parentElement.children) {
            if (sib === el) continue;
            const sb = box(sib);
            if (sb.width > 0 && sb.top < fb.bottom - 1 && sb.bottom > fb.top + 1) beside += sb.width + gap;
          }
        }
        const room = inner(row) - beside;
        if (box(f).width < room - 4) out.push(`pane "${id}" at ${innerWidth}px: field "${nameOf(f)}" is ${Math.round(box(f).width)}px in a ${Math.round(room)}px column`);
      }
      if (!narrow)
        for (const form of pane?.querySelectorAll(".dn-pane-body form") ?? []) {
          const mine = fields.filter((f) => f.form === form);
          const btn = form.querySelector(".dn-k-act .den-btn");
          if (mine.length !== 1 || !btn || box(btn).width === 0 || form.querySelector('input[type="radio"], input[type="checkbox"], .dn-k-act > .den-setrow-meta')) continue;
          if ([...form.querySelectorAll(".dn-k-act .den-btn")].filter((b) => box(b).width > 0).length > 1) continue;
          if (box(btn).top >= box(mine[0]).bottom - 1) out.push(`pane "${id}" at ${innerWidth}px: the one-field form "${form.closest("[data-entry]")?.dataset.entry ?? ""}" puts "${btn.textContent.trim()}" below its field`);
        }
      return out;
    },
    { sel: SHELL, narrow: width < 480 },
  );

export const footerOf = (page, sel = SHELL) =>
  page.evaluate((sel) => {
    const d = document.querySelector(sel)?.closest("dialog") ?? document.querySelector(sel);
    const items = [...(d?.querySelectorAll(".dk-ft button, .dk-ft a, .dn-k-foot button, .dn-k-foot a") ?? [])].filter((e) => e.getBoundingClientRect().width > 0);
    const label = (e) => {
      const c = e.cloneNode(true);
      for (const k of c.querySelectorAll("kbd, [aria-hidden='true']")) k.remove();
      return (e.getAttribute("aria-label") || c.textContent || "").replace(/\s+/g, " ").trim();
    };
    const isReport = (e) => e.matches("[data-den-report], [data-dk-report-open]");
    return {
      labels: items.map(label),
      lines: items
        .map((e) => e.getBoundingClientRect())
        .sort((x, y) => x.top - y.top)
        .reduce((acc, r) => (acc.length && r.top < acc[acc.length - 1] - 1 ? acc : [...acc, r.bottom]), []).length,
      reports: items.filter(isReport).length,
      reportFirst: items.length > 0 && isReport(items[0]),
      clipped: items.filter((e) => e.scrollWidth > e.clientWidth + 1 || [...e.querySelectorAll("span")].some((x) => x.scrollWidth > x.clientWidth + 1)).map(label),
      outside: items
        .filter((e) => {
          const r = e.getBoundingClientRect();
          const f = e.closest(".dk-ft, .dn-k-foot")?.getBoundingClientRect();
          return !!f && (r.right > f.right + 0.5 || r.left < f.left - 0.5);
        })
        .map(label),
      overlaps: items.flatMap((e, i) =>
        items.slice(i + 1).flatMap((o) => {
          const a = e.getBoundingClientRect();
          const b = o.getBoundingClientRect();
          return a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5 ? [`${label(e)} / ${label(o)}`] : [];
        }),
      ),
      short: (() => {
        const f = items[0]?.closest(".dk-ft, .dn-k-foot")?.getBoundingClientRect();
        const dr = d?.getBoundingClientRect();
        return f && dr ? Math.round(Math.max(Math.abs(f.left - dr.left), Math.abs(dr.right - f.right))) : 0;
      })(),
    };
  }, sel);

const CUT = " due to access control checks.";
export function watchPageErrors(page) {
  const problems = [];
  const held = [];
  const refused = new Set();
  const cancelled = new Set();
  let leaving = false;
  const path = (url) => new URL(url).pathname + new URL(url).search;
  const main = (r) => r.isNavigationRequest() && r.frame() === page.mainFrame();
  const on = {
    request: (r) => {
      if (main(r)) leaving = true;
    },
    requestfailed: (r) => {
      if (main(r)) leaving = false;
      if (!/cancelled$/i.test(r.failure()?.errorText ?? "")) refused.add(path(r.url()));
      else if (leaving) cancelled.add(path(r.url()));
    },
    framenavigated: (frame) => {
      if (frame === page.mainFrame()) leaving = false;
    },
    pageerror: (e) => {
      const line = String(e?.message ?? e).split("\n")[0];
      const own = `/${new URL(page.url()).host}/`;
      if (!line.startsWith(own) || !line.endsWith(CUT)) problems.push(line);
      else held.push({ line, leaving, at: line.slice(own.length - 1, -CUT.length) });
    },
  };
  for (const [name, fn] of Object.entries(on)) page.on(name, fn);
  return () => {
    for (const [name, fn] of Object.entries(on)) page.off(name, fn);
    const real = held.filter((h) => refused.has(h.at) || !(h.leaving || cancelled.has(h.at)));
    return [...problems, ...real.map((h) => h.line)];
  };
}

export async function settingsContract(page, o) {
  const widths = o.widths ?? [1280, 390];
  const problems = new Set();
  const bodyPanes = new Set();
  const visited = new Set();
  const pageErrors = watchPageErrors(page);
  try {
  for (const width of widths) {
    const narrow = width <= 600;
    await page.setViewportSize({ width, height: narrow ? 844 : 860 });
    await o.open(page);
    await page.waitForSelector(SHELL, { timeout: 10000 });
    if (o.footer) {
      const f = await footerOf(page);
      const want = o.footer.lines?.[width];
      if (JSON.stringify(f.labels) !== JSON.stringify(o.footer.labels)) problems.add(`at ${width}px: the footer reads ${JSON.stringify(f.labels)}, not ${JSON.stringify(o.footer.labels)}`);
      if (want != null && f.lines !== want) problems.add(`at ${width}px: the footer takes ${f.lines} line(s), not ${want}`);
      if (f.short > 1) problems.add(`at ${width}px: the footer stops ${f.short}px from the pop-up's edge`);
      if (f.overlaps.length) problems.add(`at ${width}px: footer items overlap: ${f.overlaps.join(", ")}`);
      if (f.clipped.length || f.outside.length) problems.add(`at ${width}px: the footer clips ${JSON.stringify(f.clipped)} and pushes ${JSON.stringify(f.outside)} past its edge`);
      if (f.reports !== 1 || !f.reportFirst) problems.add(`at ${width}px: the footer has ${f.reports} Report button(s)${f.reportFirst ? "" : ", and none at its start"}; it needs exactly one, first`);
    }
    const listed = await page.$$eval(ROWS, (as) => [...new Set(as.map((a) => a.dataset.pane))]);
    if (!listed.length) problems.add(`at ${width}px: no sections in the side list`);
    for (const want of o.panes ?? []) if (!listed.includes(want)) problems.add(`at ${width}px: pane "${want}" is not in the side list`);
    const panes = o.panes ? listed.filter((p) => o.panes.includes(p)) : listed;
    for (const pane of panes) {
      if (narrow) {
        const back = page.locator(`${SHELL} .dn-pane:not([hidden]) .dn-back`);
        if (await back.isVisible().catch(() => false)) await back.click();
      }
      await page.locator(`${ROWS}[data-pane="${pane}"]`).first().click();
      try {
        await settle(page);
      } catch {
        problems.add(`pane "${pane}" at ${width}px: did not finish loading in 10s`);
        continue;
      }
      visited.add(pane);
      await page.$$eval(`${SHELL} .dn-pane:not([hidden]) .dn-k-morebtn[aria-expanded="false"]`, (all) => all.forEach((b) => b.click()));
      const shown = await page.$eval(SHELL, (d) => d.dataset.dnCurrent ?? d.querySelector(".dn-pane:not([hidden])")?.dataset.pane);
      if (shown !== pane) problems.add(`at ${width}px: clicking "${pane}" showed "${shown}"`);
      const r = await page.$eval(SHELL, settingsShellProblems, SHELL_KINDS);
      for (const b of r.bad) problems.add(b);
      for (const b of r.bodyPanes) bodyPanes.add(b);
      for (const p of await sizeProblems(page, width)) problems.add(p);
      for (const p of await fitProblems(page, width)) problems.add(p);
      if (width < 480) for (const p of await retryProblems(page)) problems.add(p);
    }
    const first = panes[0];
    if (first) {
      if (narrow) {
        const back = page.locator(`${SHELL} .dn-pane:not([hidden]) .dn-back`);
        if (await back.isVisible().catch(() => false)) await back.click();
      }
      const title = (await page.locator(`${ROWS}[data-pane="${first}"]`).first().textContent())?.trim() ?? "";
      await page.locator(`${SHELL} .dn-q`).fill(title);
      const hit = await page.waitForFunction(
        ({ sel, p }) => [...document.querySelectorAll(`${sel} .dn-side [data-pane="${p}"]`)].some((a) => a.getClientRects().length && !a.closest("[hidden]")),
        { sel: SHELL, p: first },
        { timeout: 3000 },
      ).catch(() => null);
      if (!hit) problems.add(`at ${width}px: searching "${title}" doesn't show its section`);
      await page.locator(`${SHELL} .dn-q`).fill("");
    }
    if (await page.$("dialog[data-dn-shell][open]")) {
      await page.keyboard.press("Escape");
      if (await page.locator(`${SHELL} .dn-q`).evaluate((q) => q === document.activeElement).catch(() => false)) await page.keyboard.press("Escape");
      const open = await page.waitForFunction(() => !document.querySelector("dialog[data-dn-shell][open]"), null, { timeout: 3000 }).then(() => false, () => true);
      if (open) problems.add(`at ${width}px: Esc doesn't close Settings`);
    }
  }
  } finally {
    for (const line of pageErrors()) problems.add(`page error: ${line}`);
  }
  return { problems: [...problems], bodyPanes: [...bodyPanes], visited: [...visited] };
}

export async function expectSettingsContract(page, o) {
  const r = await settingsContract(page, o);
  const allowed = new Set(o.allowBodyPanes ?? []);
  const left = r.bodyPanes.filter((p) => !allowed.has(p));
  const lines = [...r.problems, ...left.map((p) => `pane "${p}" still draws its own body (data-dn-body), not kit rows`)];
  if (lines.length) throw new Error(`settings contract:\n- ${lines.join("\n- ")}`);
  return r;
}
