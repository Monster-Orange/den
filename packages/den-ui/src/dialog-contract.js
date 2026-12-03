const FRAME = "dialog.dk-panel[open], dialog.dk-panel:popover-open";

export const frameProblems = (page) =>
  page.evaluate((sel) => {
    const out = [];
    const all = [...document.querySelectorAll(sel)];
    const d = all[all.length - 1];
    if (!d) return [`at ${innerWidth}px: no kit pop-up is open`];
    const vw = innerWidth;
    const vh = innerHeight;
    const box = (el) => el.getBoundingClientRect();
    const seen = (el) => box(el).width > 0 && box(el).height > 0 && !el.closest("[hidden]");
    const hd = d.querySelector(":scope > .dk-hd");
    const name = (hd?.querySelector("h2")?.textContent ?? "").trim() || d.id || "?";
    const say = (s) => out.push(`"${name}" at ${vw}px: ${s}`);
    const tap = vw <= 720 ? 44 : 36;
    if (!hd || d.firstElementChild !== hd) say("the header is not its first part");
    else {
      if (!name || name === "?") say("the header has no title");
      const x = hd.querySelector('[data-dk="close"]');
      if (!x || !seen(x)) say("the header has no ✕");
      else {
        if (!(x.getAttribute("aria-label") ?? "").trim()) say("the ✕ has no name");
        const right = Math.max(...[...hd.querySelectorAll("button, a, h2, .dk-sub")].filter(seen).map((e) => box(e).right));
        if (box(x).right < right - 1) say("the ✕ is not at the header's end");
        if (Math.round(box(x).width) < tap || Math.round(box(x).height) < tap) say(`the ✕ is ${Math.round(box(x).width)}x${Math.round(box(x).height)}px, under ${tap}`);
      }
    }
    const body = d.querySelector(".dk-body");
    if (!body) say("it has no body");
    else {
      const scrolls = (el) => /^(auto|scroll)$/.test(getComputedStyle(el).overflowY);
      if (!scrolls(body) && ![...body.querySelectorAll("*")].some(scrolls)) say("its body does not scroll");
    }
    const ft = [...d.querySelectorAll(".dk-ft")].pop();
    if (!ft || !seen(ft)) say("it has no footer");
    else {
      const start = ft.querySelector(":scope > [data-dk-start]");
      if (!start || ft.firstElementChild !== start || !start.querySelector("button, a")) say("the footer has no Report at its start");
      const acts = [...ft.querySelectorAll(":scope > .den-btn")].filter(seen);
      const main = acts.filter((b) => b.matches(".dk-primary, .dk-danger"));
      if (main.length && acts[acts.length - 1] !== main[main.length - 1]) say("the primary is not the footer's last action");
      const cs = getComputedStyle(ft);
      const right = box(ft).right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth);
      const last = acts[acts.length - 1];
      if (last && Math.abs(box(last).right - right) > 2) say(`the footer's last action ends ${Math.round(right - box(last).right)}px short of its end`);
      if (vw <= 480) {
        for (const b of [...acts, ...start?.querySelectorAll(".den-btn") ?? []].filter(seen))
          if (Math.round(box(b).height) < 44) say(`"${b.textContent.trim()}" is ${Math.round(box(b).height)}px tall, under 44`);
        const left = box(ft).left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
        if (last) {
          const row = acts.filter((b) => Math.abs(box(b).top - box(last).top) < 2);
          if (Math.abs(Math.min(...row.map((b) => box(b).left)) - left) > 2) say("the footer's actions do not fill its width");
        }
      }
      if (Math.abs(box(ft).bottom - (box(d).bottom - parseFloat(getComputedStyle(d).borderBottomWidth))) > 2) say("the footer is not pinned to its bottom");
    }
    const dcs = getComputedStyle(d);
    const inL = box(d).left + parseFloat(dcs.borderLeftWidth);
    const inR = box(d).right - parseFloat(dcs.borderRightWidth);
    for (const f of [ft, ...d.querySelectorAll(".dn-k-foot")].filter((f) => f && seen(f))) {
      const name = f.matches(".dk-ft") ? "footer" : "form's footer";
      if (Math.abs(box(f).left - inL) > 1 || Math.abs(box(f).right - inR) > 1) say(`the ${name} spans ${Math.round(box(f).left)} to ${Math.round(box(f).right)}, not the pop-up's ${Math.round(inL)} to ${Math.round(inR)}`);
      const items = [...f.querySelectorAll("button, a")].filter(seen);
      for (let i = 0; i < items.length; i++)
        for (const o of items.slice(i + 1)) {
          const p = box(items[i]);
          const q = box(o);
          if (p.left < q.right - 0.5 && q.left < p.right - 0.5 && p.top < q.bottom - 0.5 && q.top < p.bottom - 0.5) say(`in the ${name}, "${items[i].textContent.trim()}" and "${o.textContent.trim()}" overlap`);
        }
    }
    const r = box(d);
    if (r.top < -1 || r.bottom > vh + 1 || r.left < -1 || r.right > vw + 1) say(`it runs off the screen (${Math.round(r.left)},${Math.round(r.top)} to ${Math.round(r.right)},${Math.round(r.bottom)})`);
    if (d.scrollHeight > d.clientHeight + 1) say("the pop-up itself scrolls, not only its body");
    if (document.documentElement.scrollWidth > vw + 1) say("the page scrolls sideways");
    return out;
  }, FRAME);

export async function dialogContract(page, o) {
  const sizes = o.sizes ?? [[1280, 800], [390, 844]];
  const problems = new Set();
  const onError = (e) => problems.add(`page error: ${String(e?.message ?? e).split("\n")[0]}`);
  page.on("pageerror", onError);
  try {
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await o.open(page);
      const up = await page.waitForSelector(FRAME, { timeout: 10000 }).then(() => true, () => false);
      if (!up) {
        problems.add(`at ${width}px: no kit pop-up opened`);
        continue;
      }
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      for (const p of await frameProblems(page)) problems.add(p);
    }
  } finally {
    page.off("pageerror", onError);
  }
  return { problems: [...problems] };
}

export async function expectDialogContract(page, o) {
  const r = await dialogContract(page, o);
  if (r.problems.length) throw new Error(`dialog contract:\n- ${r.problems.join("\n- ")}`);
  return r;
}
