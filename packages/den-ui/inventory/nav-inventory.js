import { readFileSync, existsSync } from "node:fs";
import * as path from "node:path";
import { FONTS_DIR } from "#den-ui-fonts-dir";

export const STYLE_PROPS = [
  "display",
  "visibility",
  "height",
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius",
  "background-color",
  "border-top-width",
  "border-top-style",
  "border-top-color",
  "border-right-width",
  "border-right-style",
  "border-right-color",
  "border-bottom-width",
  "border-bottom-style",
  "border-bottom-color",
  "border-left-width",
  "border-left-style",
  "border-left-color",
  "font-size",
  "font-weight",
  "font-family",
  "font-style",
  "line-height",
  "letter-spacing",
  "text-transform",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "row-gap",
  "column-gap",
  "color",
  "opacity",
  "box-shadow",
];

export const COLOR_PROPS = STYLE_PROPS.filter((p) => /color$/.test(p));

export const TOKEN_PROPS = [...COLOR_PROPS, "font-family"];

export const NAV_INVENTORY_VERSION = 2;

export const NAV_THEME = { id: "den", version: "2.0.1" };

export const NAV_BROWSER_IMAGE =
  "mcr.microsoft.com/playwright:v1.66.1-noble@sha256:6e4815b5ff11cda4a541946976a4d75be8ad3aa034198628327e1e251067d79e";

export const FINGERPRINT_TEXT =
  "Search pages, services, actions… Report ⌘K ⌘⇧F v9.9.0 0123456789";

export async function collectNav(page, opts = {}) {
  const snap = await page.evaluate(
    ({ props, colorProps, line }) => {
      const round = (n) => Math.round(n * 100) / 100;
      const ROLES = {
        a: "link",
        button: "button",
        nav: "navigation",
        header: "banner",
        input: "textbox",
        select: "combobox",
        img: "img",
        h1: "heading",
        h2: "heading",
        h3: "heading",
        ul: "list",
        li: "listitem",
        dialog: "dialog",
      };
      const textOf = (el) => (el.textContent || "").replace(/\s+/g, " ").trim();
      const nameOf = (el) => {
        const label = el.getAttribute("aria-label");
        if (label) return label.trim();
        const by = el.getAttribute("aria-labelledby");
        if (by) {
          const t = by
            .split(/\s+/)
            .map((id) => document.getElementById(id))
            .filter(Boolean)
            .map(textOf)
            .join(" ")
            .trim();
          if (t) return t;
        }
        const alt = el.getAttribute("alt");
        if (alt) return alt.trim();
        const tag = el.tagName.toLowerCase();
        const fromText =
          tag !== "svg" &&
          (/^(a|button|kbd|label|h[1-6])$/.test(tag) ||
            el.children.length === 0);
        const t = fromText ? textOf(el) : "";
        if (t) return t;
        return (el.getAttribute("title") || "").trim();
      };
      const roleOf = (el) => {
        const r = el.getAttribute("role");
        if (r) return r;
        const tag = el.tagName.toLowerCase();
        if (tag === "a" && !el.hasAttribute("href")) return "a";
        return ROLES[tag] || tag;
      };
      const step = (el) => {
        const tag = el.tagName.toLowerCase();
        const c = el.classList[0];
        return c ? `${tag}.${c}` : tag;
      };
      const keyOf = (el, parentKey) => {
        if (el.id) return `#${el.id}`;
        const nav = el.getAttribute("data-nav");
        if (nav) return `[data-nav="${nav}"]`;
        const s = step(el);
        const parent = el.parentElement;
        const same = parent
          ? Array.from(parent.children).filter(
              (k) => !k.id && !k.getAttribute("data-nav") && step(k) === s,
            )
          : [el];
        const n = same.indexOf(el);
        const here = same.length > 1 ? `${s}[${n + 1}]` : s;
        return parentKey ? `${parentKey} > ${here}` : here;
      };
      const moved = document.querySelector(".den-ver-foot");
      const movedWas = moved ? moved.style.display : "";
      if (moved) moved.style.display = "none";
      const out = [];
      const used = new Map();
      const walk = (el, pathKey, boxParent, slot, hostIn) => {
        if (el.hidden) return slot;
        const cs = getComputedStyle(el);
        if (cs.display === "none") return slot;
        const mySlot = el.classList.contains("den-rail-grow") ? "foot" : slot;
        let key = keyOf(el, pathKey);
        const n = (used.get(key) || 0) + 1;
        used.set(key, n);
        if (n > 1) key += `{${n}}`;
        const navRole = el.getAttribute("data-nav-role");
        const host = navRole
          ? { role: navRole, key }
          : hostIn
            ? { role: hostIn.role, key: hostIn.key }
            : null;
        const boxed = el.getClientRects().length > 0;
        if (navRole && boxed) {
          const rg = document.createRange();
          rg.selectNodeContents(el);
          const px = (p) => parseFloat(cs.getPropertyValue(p)) || 0;
          const edge =
            px("padding-left") +
            px("padding-right") +
            px("border-left-width") +
            px("border-right-width");
          const w = el.getBoundingClientRect().width;
          host.fit = round(
            Math.min(w, rg.getBoundingClientRect().width + edge),
          );
        }
        if (boxed) {
          const r = el.getBoundingClientRect();
          const style = {};
          for (const p of props) style[p] = cs.getPropertyValue(p);
          out.push({
            key,
            parent: boxParent,
            slot: mySlot,
            role: roleOf(el),
            tag: el.tagName.toLowerCase(),
            name: nameOf(el),
            classes: Array.from(el.classList),
            box: {
              x: round(r.x),
              y: round(r.y),
              w: round(r.width),
              h: round(r.height),
            },
            style,
            ...(host ? { host } : {}),
            ...(el.getAttribute("data-nav-name") === "host"
              ? { hostName: true }
              : {}),
            ...(el.getAttribute("data-nav-role") === "crumb" &&
            (() => {
              const k = el.querySelector(":scope > .den-k");
              const v = el.lastElementChild;
              if (!k || !v || v === k) return false;
              const kw = k.getClientRects().length
                ? k.getBoundingClientRect().width
                : 0;
              const vw = v.getClientRects().length
                ? v.getBoundingClientRect().width
                : 0;
              return kw > 1 && vw < 8;
            })()
              ? { labelOnly: true }
              : {}),
            ...(el.hasAttribute("data-nav-shape")
              ? { shape: el.getAttribute("data-nav-shape") }
              : {}),
            ...(el.matches("header.den-top") &&
            (el.hasAttribute("data-fit") || el.hasAttribute("data-fold"))
              ? { fit: el.getAttribute("data-fit") || "fold" }
              : {}),
            ...(el.matches("header.den-top") &&
            document.querySelector(".den-menu-btn")
              ? { menu: true }
              : {}),
            ...(el.matches("header.den-top") &&
            document.querySelector("nav.den-rail, .den-rail")
              ? { rail: true }
              : {}),
            ...(el.hasAttribute("data-nav-legacy") ? { legacy: true } : {}),
            ...(el.hasAttribute("data-den-account")
              ? {
                  account: true,
                  lines: el.querySelectorAll(
                    ".den-acct-n, .den-acct-l, .den-acct-r",
                  ).length,
                }
              : {}),
            ...(el.hasAttribute("data-nav-kit")
              ? { kit: el.getAttribute("data-nav-kit") }
              : {}),
            ...(el.hasAttribute("data-nav-kind")
              ? { kind: el.getAttribute("data-nav-kind") }
              : {}),
            ...(el.hasAttribute("data-nav-off")
              ? { off: el.getAttribute("data-nav-off") }
              : {}),
            ...(el.hasAttribute("data-nav-host-text")
              ? { hostText: el.getAttribute("data-nav-host-text") }
              : {}),
          });
        }
        if (el.tagName.toLowerCase() === "svg") return mySlot;
        let kidSlot = mySlot;
        for (const k of Array.from(el.children)) {
          kidSlot = walk(k, key, boxed ? key : boxParent, kidSlot, host);
        }
        return kidSlot === "foot" ? "foot" : mySlot;
      };
      const top = document.querySelector("header.den-top");
      const rail = document.querySelector("nav.den-rail, .den-rail");
      if (top) walk(top, null, null, "top", null);
      if (rail) walk(rail, null, null, "rail", null);

      const names = new Set();
      const scan = (rules) => {
        for (const r of Array.from(rules || [])) {
          if (r.cssRules && !r.selectorText) scan(r.cssRules);
          if (!r.selectorText || !r.style) continue;
          if (!/:root|\bhtml\b/.test(r.selectorText)) continue;
          for (const p of Array.from(r.style))
            if (p.startsWith("--")) names.add(p);
          if (r.cssRules) scan(r.cssRules);
        }
      };
      for (const sh of Array.from(document.styleSheets)) {
        try {
          scan(sh.cssRules);
        } catch {
          /* empty */
        }
      }
      const rootCs = getComputedStyle(document.documentElement);
      const probe = document.createElement("span");
      probe.setAttribute("aria-hidden", "true");
      document.documentElement.appendChild(probe);
      const byValue = {};
      const note = (v, name) => (byValue[v] = byValue[v] || []).push(name);
      for (const name of [...names].sort()) {
        const v = rootCs.getPropertyValue(name).trim();
        if (!v) continue;
        if (CSS.supports("color", v)) {
          probe.style.color = "";
          probe.style.color = v;
          note(getComputedStyle(probe).color, name);
        } else if (CSS.supports("font-family", v)) {
          probe.style.fontFamily = "";
          probe.style.fontFamily = v;
          note(getComputedStyle(probe).fontFamily, name);
        }
      }
      probe.remove();
      const seen = new Set();
      for (const e of out) for (const p of colorProps) seen.add(e.style[p]);
      const tokens = {};
      for (const c of [...seen].sort()) if (byValue[c]) tokens[c] = byValue[c];
      const faces = {};
      const span = document.createElement("span");
      span.setAttribute("aria-hidden", "true");
      for (const [k, v] of Object.entries({
        position: "absolute",
        left: "-10000px",
        top: "0",
        "white-space": "pre",
        "letter-spacing": "normal",
        visibility: "hidden",
      }))
        span.style.setProperty(k, v);
      span.textContent = line;
      document.body.appendChild(span);
      const faceKeys = new Set();
      for (const fam of [
        "sans-serif",
        "serif",
        "monospace",
        rootCs.getPropertyValue("--sans").replace(/\s+/g, " ").trim(),
        rootCs.getPropertyValue("--mono").replace(/\s+/g, " ").trim(),
      ])
        if (fam)
          for (const wt of ["400", "500"]) faceKeys.add(`${wt} 14px ${fam}`);
      for (const f of [...faceKeys].sort()) {
        const [weight, size, ...family] = f.split(" ");
        span.style.setProperty("font-weight", weight);
        span.style.setProperty("font-size", size);
        span.style.setProperty("font-family", family.join(" "));
        faces[f] = Math.round(span.getBoundingClientRect().width * 1000) / 1000;
      }
      span.remove();
      if (moved) moved.style.display = movedWas;
      return {
        viewport: { w: innerWidth, h: innerHeight },
        env: { userAgent: navigator.userAgent, faces },
        elements: out,
        tokens,
      };
    },
    { props: STYLE_PROPS, colorProps: TOKEN_PROPS, line: FINGERPRINT_TEXT },
  );
  if (opts.image) snap.env.image = opts.image;
  if (opts.theme)
    snap.env.theme = { id: opts.theme.id, version: opts.theme.version };
  return { version: NAV_INVENTORY_VERSION, ...snap };
}

export function fingerprint(snap) {
  const env = snap.env || {};
  const faces = env.faces || {};
  return JSON.stringify([
    env.userAgent || "",
    Object.keys(faces)
      .map((k) => [navFamily(k), faces[k]])
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
  ]);
}

export function navFamily(s) {
  return String(s ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function envWords(snap) {
  const env = snap.env || {};
  return `${env.image || "an unnamed browser"} (${env.userAgent || "?"})`;
}

function slotMatches(s, e) {
  if (s.startsWith(".") && !s.includes(" "))
    return e.classes.includes(s.slice(1));
  return e.key === s;
}

function kept(snap, hostSlots) {
  const byKey = new Map(snap.elements.map((e) => [e.key, e]));
  const inSlot = (e) => {
    for (let x = e; x; x = x.parent ? byKey.get(x.parent) : undefined)
      if (hostSlots.some((s) => slotMatches(s, x))) return true;
    return false;
  };
  return snap.elements.filter((e) => !inSlot(e));
}

function slotShifts(actual, reference, hostSlots, extra = {}) {
  const roots = (snap) => {
    const byKey = new Map(snap.elements.map((e) => [e.key, e]));
    const out = new Map();
    for (const e of snap.elements) {
      if (!hostSlots.some((s) => slotMatches(s, e))) continue;
      let inner = false;
      for (
        let x = e.parent && byKey.get(e.parent);
        x;
        x = x.parent && byKey.get(x.parent)
      )
        if (hostSlots.some((s) => slotMatches(s, x))) inner = true;
      if (inner) continue;
      const parent = e.parent && byKey.get(e.parent);
      const gap = parseFloat(parent ? parent.style["column-gap"] : "") || 0;
      out.set(e.key, { slot: e.slot, w: e.box.w, gap });
    }
    return out;
  };
  const a = roots(actual);
  const r = roots(reference);
  const deltas = {};
  for (const k of new Set([...a.keys(), ...r.keys()])) {
    const x = a.get(k);
    const y = r.get(k);
    const slot = (x || y).slot;
    const d = x && y ? x.w - y.w : x ? x.w + x.gap : -(y.w + y.gap);
    if (d) (deltas[slot] = deltas[slot] || []).push(d);
  }
  for (const [slot, ds] of Object.entries(extra))
    for (const d of ds) if (d) (deltas[slot] = deltas[slot] || []).push(d);
  const sums = {};
  for (const [slot, ds] of Object.entries(deltas)) {
    let set = [0];
    for (const d of ds.slice(0, 8)) set = [...set, ...set.map((v) => v + d)];
    sums[slot] = set.flatMap((v) => [v, -v]);
  }
  return sums;
}

function lcs(a, b) {
  const n = a.length;
  const m = b.length;
  const t = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      t[i][j] =
        a[i] === b[j]
          ? t[i + 1][j + 1] + 1
          : Math.max(t[i + 1][j], t[i][j + 1]);
  const keep = new Set();
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[i] === b[j]) {
      keep.add(a[i]);
      i++;
      j++;
    } else if (t[i + 1][j] >= t[i][j + 1]) i++;
    else j++;
  }
  return keep;
}

const COLUMN = ["rail", "foot"];

export const TOP_RIGHT_MIN = 380;
export const TOP_LEFT_MIN = 220;
export const SEARCH_MIN = 44;
export const SEARCH_W = 240;
export function searchSlot(viewportW) {
  const pad = 12;
  const gap = 8;
  if (viewportW > 720) {
    const room = viewportW - 2 * pad - 2 * gap - TOP_RIGHT_MIN;
    const slot = Math.max(SEARCH_MIN, Math.min(304, room - TOP_LEFT_MIN));
    const left = Math.max(0, Math.min(444, room - slot));
    return { x: pad + left + gap, w: Math.min(SEARCH_W, slot) };
  }
  return { x: pad + (viewportW < 480 ? 62 : 200) + gap, w: 32 };
}

const TOP_LEFT_KEY = "header.den-top > div.den-left";

export function topCrowding(snap, tolerance = 2) {
  const slot = searchSlot(snap.viewport.w);
  const top = snap.elements.find(
    (e) => e.slot === "top" && e.tag === "header" && e.parent == null,
  );
  const left = snap.elements.find((e) => e.key === TOP_LEFT_KEY && e.box);
  const gap = top ? parseFloat(top.style?.["column-gap"]) || 8 : 8;
  const after =
    left && snap.viewport.w > 720 ? left.box.x + left.box.w + gap : 0;
  const fit = top?.fit != null;
  const pushed = after > slot.x + tolerance;
  return {
    fit,
    crowded: fit || pushed,
    x: fit && after ? after : Math.max(slot.x, after),
  };
}

const oneRow = (snap) =>
  snap.viewport.w <= 720 &&
  snap.elements.some(
    (e) =>
      e.slot === "top" && e.box?.h >= 44 && e.classes.includes("den-scope-btn"),
  );

export function searchSlotDiffs(snap, tolerance = 2) {
  const out = [];
  const single = oneRow(snap);
  const slot = searchSlot(snap.viewport.w);
  const { crowded, x } = topCrowding(snap, tolerance);
  for (const e of snap.elements) {
    if (e.slot !== "top" || !e.classes.includes("den-search") || !e.box)
      continue;
    const near = (a, b) => Math.abs(a - b) <= tolerance;
    if (!single && !near(e.box.x, x))
      out.push({
        key: e.key,
        slot: e.slot,
        property: "slot.x",
        reference: String(x),
        actual: String(e.box.x),
      });
    const fits = single
      ? near(e.box.w, SEARCH_MIN)
      : crowded
        ? e.box.w >= Math.min(SEARCH_MIN, slot.w) - tolerance &&
          e.box.w <= slot.w + tolerance
        : near(e.box.w, slot.w);
    if (!fits)
      out.push({
        key: e.key,
        slot: e.slot,
        property: "slot.w",
        reference: String(single ? SEARCH_MIN : slot.w),
        actual: String(e.box.w),
      });
  }
  return out;
}

export const ACCOUNT_SHAPES = { "name,login": 2, login: 1, local: 1 };

export const TOP_SHAPES = ["no-rail"];

export function railShapeDiffs(snap) {
  const out = [];
  const top = snap.elements.find(
    (e) => e.slot === "top" && e.tag === "header" && e.parent == null,
  );
  if (!top || top.shape == null) return out;
  const diff = (property, reference, actual) =>
    out.push({ key: top.key, slot: top.slot, property, reference, actual });
  if (!TOP_SHAPES.includes(top.shape)) {
    diff("shape", `(default) | ${TOP_SHAPES.join(" | ")}`, top.shape);
    return out;
  }
  if (top.menu || snap.elements.some((e) => e.classes.includes("den-menu-btn")))
    diff("menu", "absent (no-rail)", "☰ drawn");
  if (top.rail || snap.elements.some((e) => e.slot !== "top"))
    diff("rail", "absent (no-rail)", "rail drawn");
  return out;
}

export function versionSlotW(viewportW) {
  return viewportW > 1100 ? 96 : viewportW > 720 ? 64 : 0;
}

export function topSlotDiffs(snap, tolerance = 2) {
  const out = searchSlotDiffs(snap, tolerance);
  const vw = snap.viewport.w;
  if (vw <= 720) return out;
  const near = (a, b) => Math.abs(a - b) <= tolerance;
  const find = (pred) =>
    snap.elements.find((e) => e.slot === "top" && e.box && pred(e));
  const ap = find((e) => e.key === "#appearance-btn");
  const ver = find((e) => e.key === "#version-pill");
  const bell = find((e) => e.key === "#den-bell");
  const rb = find((e) => e.classes.includes("den-rb-top"));
  const push = (e, property, want, got) =>
    out.push({
      key: e.key,
      slot: e.slot,
      property,
      reference: String(Math.round(want * 100) / 100),
      actual: String(Math.round(got * 100) / 100),
    });
  let right = vw - 12;
  for (const e of [ap, ver, bell, rb]) {
    if (!e) continue;
    if (e === ver && !near(e.box.w, versionSlotW(vw)))
      push(e, "slot.w", versionSlotW(vw), e.box.w);
    const wantX = right - e.box.w;
    if (!near(e.box.x, wantX)) push(e, "slot.x", wantX, e.box.x);
    right = e.box.x - 4;
  }
  return out;
}

export function navWarnings(snap) {
  const out = [];
  for (const e of snap.elements) {
    if (e.account && e.shape == null)
      out.push(
        `account: ${e.key} is not the kit's (host HTML; draw it with accountHtml)`,
      );
    if (e.hostText)
      out.push(
        `rail entry: ${e.key} has the host's ${e.hostText} (pass data: the kit owns its words)`,
      );
    if (
      e.slot === "top" &&
      e.classes.includes("den-search") &&
      e.kit !== "search"
    )
      out.push(
        `search: ${e.key} is not the kit's (host HTML; draw it with searchHtml)`,
      );
  }
  return out;
}

export const PINNED_CLASSES = [
  "den-search",
  "den-rb-top",
  "den-bell",
  "v-pill",
  "appearance-btn",
];

function hostExtent(snap) {
  const byKey = new Map(snap.elements.map((e) => [e.key, e]));
  const row = {};
  const column = {};
  for (const e of snap.elements) {
    if (!e.host || e.host.key !== e.key) continue;
    const parent = e.parent && byKey.get(e.parent);
    const r = e.host.role;
    if (COLUMN.includes(e.slot)) {
      const gap = parseFloat(parent ? parent.style["row-gap"] : "") || 0;
      column[r] = (column[r] || 0) + e.box.h + gap;
    } else {
      const gap = parseFloat(parent ? parent.style["column-gap"] : "") || 0;
      row[e.slot] = row[e.slot] || {};
      const w = e.host.fit == null ? e.box.w : e.host.fit;
      row[e.slot][r] = (row[e.slot][r] || 0) + w + gap;
    }
  }
  return { row, column };
}

function subsetSums(ds) {
  let set = [0];
  for (const d of ds.filter(Boolean).slice(0, 8))
    set = [...set, ...set.map((v) => v + d)];
  return set.flatMap((v) => [v, -v]);
}

function firstOfRoles(els) {
  const roots = new Map();
  for (const e of els)
    if (e.host && !roots.has(e.host.role)) roots.set(e.host.role, e.host.key);
  const out = new Map();
  for (const e of els) {
    if (!e.host || roots.get(e.host.role) !== e.host.key) continue;
    const root = e.host.key;
    const tail =
      e.key === root
        ? ""
        : e.key.startsWith(root)
          ? e.key.slice(root.length)
          : null;
    if (tail != null) out.set(`${e.host.role}|${tail}`, e);
  }
  return out;
}

export function compareNav(actual, reference, opts = {}) {
  const hostSlots = opts.hostSlots || [];
  const themeTokens = new Set(opts.themeTokens || []);
  const tol = opts.tolerance == null ? 2 : opts.tolerance;
  const diffs = [];
  const add = (e, property, ref, act) =>
    diffs.push({
      key: e.key,
      slot: e.slot,
      property,
      reference: ref,
      actual: act,
    });
  if (reference.version !== NAV_INVENTORY_VERSION)
    return [
      {
        key: "(snapshot)",
        slot: "",
        property: "version",
        reference: String(reference.version),
        actual: String(NAV_INVENTORY_VERSION),
      },
    ];
  if (fingerprint(actual) !== fingerprint(reference))
    return [
      {
        key: "(snapshot)",
        slot: "",
        property: "env",
        reference: `reference taken on ${envWords(reference)}`,
        actual: `running on ${envWords(actual)}`,
      },
    ];
  const themeWords = (snap) => {
    const t = (snap.env || {}).theme;
    return t ? `${t.id} ${t.version}` : "no named theme";
  };
  if (themeWords(actual) !== themeWords(reference))
    return [
      {
        key: "(snapshot)",
        slot: "",
        property: "theme",
        reference: `reference taken in theme ${themeWords(reference)}`,
        actual: `running in theme ${themeWords(actual)}`,
      },
    ];
  const allWant = kept(reference, hostSlots);
  const allGot = kept(actual, hostSlots);
  const want = allWant.filter((e) => !e.host);
  const got = allGot.filter((e) => !e.host);
  const holders = (snap) => {
    const byKey = new Map(snap.elements.map((e) => [e.key, e]));
    const out = new Set();
    for (const e of snap.elements)
      if (e.host)
        for (
          let x = e.parent && byKey.get(e.parent);
          x;
          x = x.parent && byKey.get(x.parent)
        )
          out.add(x.key);
    return out;
  };
  const holdsHost = new Set([...holders(reference), ...holders(actual)]);
  const pinnedKeys = new Set();
  {
    const isRoot = (e) =>
      e.slot === "top" && e.classes.some((c) => PINNED_CLASSES.includes(c));
    const byKey = new Map(reference.elements.map((e) => [e.key, e]));
    for (const e of reference.elements)
      for (let x = e; x; x = x.parent && byKey.get(x.parent))
        if (isRoot(x)) {
          pinnedKeys.add(e.key);
          break;
        }
  }
  const wantBy = new Map(want.map((e) => [e.key, e]));
  const gotBy = new Map(got.map((e) => [e.key, e]));
  for (const e of want)
    if (!gotBy.has(e.key)) add(e, "element", "present", "missing");
  for (const e of got)
    if (!wantBy.has(e.key)) add(e, "element", "absent", "extra");
  const a = want.filter((e) => gotBy.has(e.key)).map((e) => e.key);
  const b = got.filter((e) => wantBy.has(e.key)).map((e) => e.key);
  const inOrder = lcs(a, b);
  for (const k of a)
    if (!inOrder.has(k))
      add(
        wantBy.get(k),
        "order",
        `#${a.indexOf(k) + 1} of ${a.length}`,
        `#${b.indexOf(k) + 1} of ${b.length}`,
      );
  const tokenOf = (snap, c) => (snap.tokens && snap.tokens[c]) || [];
  const ea = hostExtent(actual);
  const er = hostExtent(reference);
  const rowDeltas = {};
  for (const slot of new Set([
    ...Object.keys(ea.row),
    ...Object.keys(er.row),
  ])) {
    const a = ea.row[slot] || {};
    const r = er.row[slot] || {};
    rowDeltas[slot] = [...new Set([...Object.keys(a), ...Object.keys(r)])].map(
      (k) => (a[k] || 0) - (r[k] || 0),
    );
  }
  const shifts = slotShifts(actual, reference, hostSlots, rowDeltas);
  const drops = subsetSums(
    [...new Set([...Object.keys(ea.column), ...Object.keys(er.column)])].map(
      (k) => (ea.column[k] || 0) - (er.column[k] || 0),
    ),
  );
  diffs.push(...topSlotDiffs(actual, tol));
  diffs.push(...railShapeDiffs(actual));
  {
    const wantKind = new Map(allWant.map((e) => [e.key, e]));
    for (const g of allGot) {
      const w = wantKind.get(g.key);
      if (w && (w.kind ?? "") !== (g.kind ?? ""))
        add(w, "kind", w.kind ?? "(none)", g.kind ?? "(none)");
      if (w && (w.off ?? "") !== (g.off ?? ""))
        add(w, "off", w.off ?? "(none)", g.off ?? "(none)");
    }
  }
  for (const g of actual.elements)
    if (g.hostText)
      diffs.push({
        key: g.key,
        slot: g.slot,
        property: "hostText",
        reference: "none",
        actual: g.hostText,
      });
  for (const g of actual.elements)
    if (g.labelOnly)
      diffs.push({
        key: g.key,
        slot: g.slot,
        property: "crumb.value",
        reference: "shown",
        actual: "hidden while its label shows",
      });
  for (const w of want) {
    const g = gotBy.get(w.key);
    if (!g) continue;
    for (const p of ["slot", "role", "tag", "name"])
      if (
        w[p] !== g[p] &&
        !(p === "name" && (holdsHost.has(w.key) || w.hostName || g.hostName))
      )
        add(w, p, w[p], g[p]);
    if (g.account && g.shape != null) {
      const want = ACCOUNT_SHAPES[g.shape];
      if (want == null || (g.lines != null && g.lines !== want))
        add(
          w,
          "shape",
          "name,login | login | local",
          `${g.shape} (${g.lines} lines)`,
        );
    } else if ((w.shape ?? "") !== (g.shape ?? ""))
      add(w, "shape", w.shape, g.shape);
    if (g.legacy && !w.legacy)
      add(w, "legacy", "data", "label/detail (deprecated)");
    const wc = w.classes.join(" ");
    const gc = g.classes.join(" ");
    if (wc !== gc) add(w, "classes", wc, gc);
    const edges = (x) => ({
      left: x.box.x,
      top: x.box.y,
      right: Math.round((x.box.x + x.box.w) * 100) / 100,
      bottom: Math.round((x.box.y + x.box.h) * 100) / 100,
    });
    const we = edges(w);
    const ge = edges(g);
    const moves = pinnedKeys.has(w.key) ? [0] : shifts[w.slot] || [0];
    for (const edge of ["left", "top", "right", "bottom"]) {
      const d = ge[edge] - we[edge];
      const ok =
        edge === "left" || edge === "right"
          ? moves.some((m) => Math.abs(d - m) <= tol)
          : COLUMN.includes(w.slot)
            ? drops.some((m) => Math.abs(d - m) <= tol)
            : Math.abs(d) <= tol;
      if (!ok) add(w, `box.${edge}`, we[edge], ge[edge]);
    }
    const grows =
      w.classes.includes("den-rail-grow") &&
      drops.some(
        (m) =>
          Math.abs(
            parseFloat(g.style.height) - parseFloat(w.style.height) - m,
          ) <= tol,
      );
    styles(w, g, grows ? ["height"] : []);
  }
  const fw = firstOfRoles(allWant);
  const fg = firstOfRoles(allGot);
  for (const [k, w] of fw) {
    const g = fg.get(k);
    if (!g) continue;
    if (Math.abs(g.box.h - w.box.h) > tol)
      add(w, "box.height", w.box.h, g.box.h);
    styles(w, g, []);
  }
  const tall = /^(box\.(height|top|bottom)|style\.height)$/;
  const acct = actual.elements.find((e) => e.account);
  const acctRef = acct && reference.elements.find((e) => e.key === acct.key);
  const acctOwn =
    acct && acctRef && (acct.lines ?? 0) !== (acctRef.lines ?? 0)
      ? (k) => k === acct.key || k.startsWith(acct.key + " >")
      : () => false;
  const kids = (snap) => {
    const n = new Map();
    for (const e of snap.elements)
      if (e.parent) n.set(e.parent, (n.get(e.parent) || 0) + 1);
    return n;
  };
  const ka = kids(actual);
  const kr = kids(reference);
  const emptyOneSide = (k) => !ka.get(k) !== !kr.get(k);
  const acctBy = new Map(actual.elements.map((e) => [e.key, e]));
  const refBy = new Map(reference.elements.map((e) => [e.key, e]));
  const acctHolders = new Set();
  if (acct && acctRef && (acct.lines ?? 0) !== (acctRef.lines ?? 0))
    for (let k = acct.parent; k && acctBy.has(k); k = acctBy.get(k).parent)
      acctHolders.add(k);
  const acctDh = acct && acctRef ? acct.box.h - acctRef.box.h : 0;
  const holdsAcct = (d) => {
    if (!acctHolders.has(d.key)) return false;
    const a = acctBy.get(d.key);
    const r = refBy.get(d.key);
    if (!r) return false;
    const dh = /height/.test(d.property)
      ? (parseFloat(a.style.height) || a.box.h) -
        (parseFloat(r.style.height) || r.box.h)
      : null;
    if (d.property === "box.top")
      return Math.abs(a.box.y - r.box.y + acctDh) <= tol;
    if (d.property === "box.bottom") return false;
    return dh != null && Math.abs(dh - acctDh) <= tol;
  };
  const { fit, crowded } = topCrowding(actual, tol);
  const always = new Set([
    "hostText",
    "crumb.value",
    "slot.x",
    "slot.w",
    "name",
  ]);
  const moved = /^(box\.|style\.width$|style\.height$)/;
  return diffs.filter(
    (d) =>
      !(
        d.slot === "top" &&
        !always.has(d.property) &&
        (fit || (crowded && moved.test(d.property)))
      ) &&
      !(
        tall.test(d.property) &&
        (acctOwn(d.key) || emptyOneSide(d.key) || holdsAcct(d))
      ),
  );
  function styles(w, g, skip) {
    for (const p of STYLE_PROPS) {
      if (skip.includes(p)) continue;
      const rv = w.style[p];
      const av = g.style[p];
      if (rv === av) continue;
      if (TOKEN_PROPS.includes(p) && themeTokens.size) {
        const rt = tokenOf(reference, rv);
        const at = tokenOf(actual, av);
        if (rt.some((t) => themeTokens.has(t) && at.includes(t))) continue;
      }
      add(w, `style.${p}`, rv, av);
    }
  }
}

export function formatNavDiffs(diffs) {
  return diffs
    .map(
      (d) => `${d.slot} ${d.key} ${d.property}: ${d.reference} → ${d.actual}`,
    )
    .join("\n");
}

const PIN_SANS = [
  "-apple-system",
  "BlinkMacSystemFont",
  "Segoe UI",
  "Noto Sans",
  "Hiragino Sans",
  "Noto Sans JP",
  "Helvetica",
  "Arial",
  "Times New Roman",
];
const PIN_MONO = ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas"];
export const PIN_FONTS_CSS = [
  ...PIN_SANS.flatMap((f) => [
    `@font-face{font-family:"${f}";font-weight:100 449;src:url(/__pin-fonts/rubik-latin-400-normal.woff2) format("woff2")}`,
    `@font-face{font-family:"${f}";font-weight:450 900;src:url(/__pin-fonts/rubik-latin-500-normal.woff2) format("woff2")}`,
  ]),
  ...PIN_MONO.map(
    (f) =>
      `@font-face{font-family:"${f}";src:url(/__pin-fonts/space-mono-latin-400-normal.woff2) format("woff2")}`,
  ),
].join("\n");

export async function pinNavFonts(context, opts = {}) {
  const dir = opts.fontsDir || FONTS_DIR;
  await context.route("**/__pin-fonts/**", (route) => {
    const name = decodeURIComponent(
      new URL(route.request().url()).pathname.split("/").pop() || "",
    );
    if (name === "pin.css")
      return route.fulfill({ contentType: "text/css", body: PIN_FONTS_CSS });
    const file = path.join(dir, path.basename(name));
    if (!/^[\w.-]+\.woff2$/.test(name) || !existsSync(file))
      return route.fulfill({ status: 404, body: "" });
    return route.fulfill({
      contentType: "font/woff2",
      body: readFileSync(file),
    });
  });
  await context.addInitScript(() => {
    const add = () => {
      const l = document.createElement("link");
      l.rel = "stylesheet";
      l.href = "/__pin-fonts/pin.css";
      document.head.prepend(l);
    };
    if (document.head) add();
    else document.addEventListener("DOMContentLoaded", add);
  });
}
