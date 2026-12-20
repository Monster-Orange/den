import { kitT } from "./strings.js";
import { icon } from "./icons.js";
import {
  accountMenuHtml,
  appearanceMenuHtml,
  bellCount,
  bellPanelHtml,
  menuFilterParts,
  menuHasFilter,
  pageMenuHtml,
  reportButtonHtml,
  waitingHtml,
} from "./shell-html.js";
import { focusBack } from "./dialog.js";

const all = (root, sel) =>
  Array.prototype.slice.call(root.querySelectorAll(sel));

export function syncPinToggles(root, isPinned, lang) {
  if (!root || !root.querySelectorAll) return;
  for (const b of all(root, "[data-pin-toggle]")) {
    const id = b.getAttribute("data-pin-toggle");
    const on = !!isPinned(id);
    const label = kitT(lang, on ? "kit.pin.unpinX" : "kit.pin.pinX", { s: id });
    b.textContent = on ? "★" : "☆";
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.setAttribute("aria-label", label);
    b.title = label;
  }
}

function fitScope(root, top, lang) {
  const left = top && top.querySelector(".den-left");
  if (!left) return;
  const names = () => all(left, ".den-scope .den-vn, .den-scope .den-org-name");
  const cut = (el) => {
    if (!el.getClientRects().length) return false;
    const text = document.createRange();
    text.selectNodeContents(el);
    return (
      text.getBoundingClientRect().width >
      el.getBoundingClientRect().width + 0.1
    );
  };
  const phone = () => window.matchMedia("(max-width: 720px)").matches;
  const chips = () => all(top, ".den-end > *").filter((el) => !el.hidden);
  const chipWordsCut = () =>
    !top.hasAttribute("data-fold") &&
    chips().some(
      (chip) =>
        cut(chip) ||
        Array.from(chip.children).some(
          (word) =>
            cut(word) ||
            (word.matches(".den-n, .den-lbl-l") &&
              !word.getClientRects().length),
        ),
    );
  const fitSearch = () => {
    top.removeAttribute("data-search");
    const words = top.querySelector(".den-search-ph");
    if (words && !phone() && cut(words))
      top.setAttribute("data-search", "icon");
  };
  const tipSearch = () => {
    const search = top.querySelector(".den-search");
    if (!search) return;
    if (!top.hasAttribute("data-search")) search.removeAttribute("title");
    else search.title = search.getAttribute("aria-label") + " (⌘K)";
  };
  const chipCut = () => {
    fitSearch();
    return chipWordsCut();
  };
  const fold = chipFold(top, lang);
  let ro = null;
  const theme = appearanceRow(root, top, lang);
  const oneRow = () => {
    if (!phone() || document.body.hasAttribute("data-phone-bar")) return false;
    if (!top.querySelector('.den-scope > [data-scope="ws"]')) return false;
    return (
      !top.querySelector('.den-scope > [data-scope="org"]') ||
      top.hasAttribute("data-org-in-menu")
    );
  };
  const speak = (on) => {
    const ws = top.querySelector('.den-scope > [data-scope="ws"]');
    if (!ws) return;
    if (!on) {
      if (ws.hasAttribute("data-den-named")) {
        ws.removeAttribute("data-den-named");
        ws.removeAttribute("aria-label");
      }
      return;
    }
    const text = (el) => (el?.textContent || "").trim();
    const org = top.querySelector(".den-scope .den-org-name");
    const name = [
      org?.getClientRects().length ? text(org) : "",
      [text(ws.querySelector(".den-vn")), text(ws.querySelector(".den-vtag"))]
        .filter(Boolean)
        .join(" "),
    ]
      .filter(Boolean)
      .join(", ");
    ws.setAttribute("data-den-named", "");
    if (ws.getAttribute("aria-label") !== name)
      ws.setAttribute("aria-label", name);
  };
  function fit() {
    top.removeAttribute("data-fit");
    top.removeAttribute("data-fold");
    theme.paint(phone());
    const one = oneRow();
    top.toggleAttribute("data-onerow", one);
    speak(one);
    if (one) {
      const count = chips().length;
      if (count) top.setAttribute("data-fold", "");
      fold?.paint(
        count,
        chips().some(
          (chip) => chip.classList.contains("bad") || chip.id === "den-lock",
        ),
      );
      tipNames();
      tipSearch();
      versionRow(root, top);
      return;
    }
    const namesCut = () => {
      fitSearch();
      return names().some(cut);
    };
    const giveWay = () => {
      for (const step of ["quiet", "tight"])
        if (namesCut() || chipCut() || top.hasAttribute("data-search"))
          top.setAttribute("data-fit", step);
    };
    giveWay();
    const tight = top.getAttribute("data-fit") === "tight";
    const count = chips().length;
    const attention = chips().some(
      (chip) => chip.classList.contains("bad") || chip.id === "den-lock",
    );
    if (count && (chipCut() || (tight && namesCut()))) {
      top.setAttribute("data-fold", "");
      fold?.paint(count, attention);
      top.removeAttribute("data-fit");
      giveWay();
    }
    fold?.paint(count, attention);
    for (const step of phone() ? ["stack"] : ["slim", "bare"])
      if (namesCut()) top.setAttribute("data-fit", step);
    tipNames();
    tipSearch();
    versionRow(root, top);
  }
  function tipNames() {
    for (const el of names()) {
      const full = (el.textContent || "").trim();
      if (cut(el)) {
        el.setAttribute("title", full);
        el.setAttribute("data-den-full", "");
      } else if (el.hasAttribute("data-den-full")) {
        el.removeAttribute("title");
        el.removeAttribute("data-den-full");
      }
      if (ro) ro.observe(el);
    }
  }
  let queued = 0;
  if (typeof ResizeObserver === "function")
    ro = new ResizeObserver(() => {
      queued ||= requestAnimationFrame(() => {
        queued = 0;
        fit();
      });
    });
  fit();
  if (ro) {
    ro.observe(top);
    ro.observe(left);
  }
  if (typeof MutationObserver === "function") {
    new MutationObserver(fit).observe(top, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["hidden", "class"],
    });
    const nav = root.querySelector(".den-rail");
    if (nav)
      new MutationObserver(() => {
        versionRow(root, top);
        theme.paint(phone());
      }).observe(nav, {
        childList: true,
        subtree: true,
      });
  }
  const pip = top.querySelector("#v-pip");
  if (pip && typeof MutationObserver === "function")
    new MutationObserver(() => versionRow(root, top)).observe(pip, {
      attributes: true,
      attributeFilter: ["style"],
    });
  if (document.fonts) document.fonts.ready.then(fit);
}

function appearanceRow(root, top, lang) {
  let btn = null;
  let home = null;
  let was = null;
  const restore = () => {
    if (!was) return;
    btn.classList.remove("den-ni");
    btn.removeAttribute("tabindex");
    btn.querySelector(".den-lbl")?.remove();
    btn.setAttribute("aria-label", was);
    was = null;
    home.appendChild(btn);
  };
  return {
    paint(phone) {
      btn = root.querySelector("#appearance-btn") || btn;
      if (!btn) return;
      const foot = root.querySelector(".den-rail .den-rail-foot");
      if (!phone || !foot) return restore();
      if (!was) {
        if (!top.contains(btn)) return;
        home = btn.parentElement;
        was = btn.getAttribute("aria-label") || kitT(lang(), "kit.appearance");
        btn.classList.add("den-ni");
        btn.tabIndex = -1;
        btn.insertAdjacentHTML("beforeend", '<span class="den-lbl"></span>');
      }
      const menu = btn.denAppearance?.() || {};
      const mode = menu.mode || "system";
      const word =
        menu.modes?.find((m) => m.value === mode)?.label ||
        kitT(lang(), "kit.mode." + mode);
      const text = kitT(lang(), "kit.appearance") + ": " + word;
      const label = btn.querySelector(".den-lbl");
      if (label.textContent !== text) label.textContent = text;
      if (btn.getAttribute("aria-label") !== text)
        btn.setAttribute("aria-label", text);
      const account = foot.querySelector("[data-den-account]");
      if (!account) {
        if (btn.parentElement !== foot) foot.appendChild(btn);
      } else if (account.previousElementSibling !== btn) account.before(btn);
    },
  };
}

function chipFold(top, lang) {
  const end = top.querySelector(".den-end");
  if (!end) return null;
  const doc = top.ownerDocument;
  let btn = null;
  const isOpen = () => top.hasAttribute("data-fold-open");
  const set = (open) => {
    top.toggleAttribute("data-fold-open", open);
    btn?.setAttribute("aria-expanded", String(open));
  };
  const make = () => {
    end.insertAdjacentHTML(
      "beforebegin",
      '<button type="button" class="den-ib den-chipfold" id="den-chip-fold" aria-expanded="false">' +
        icon("status") +
        '<span class="den-chipfold-n"></span></button>',
    );
    btn = end.previousElementSibling;
    btn.addEventListener("click", () => set(!isOpen()));
  };
  doc.addEventListener("click", (e) => {
    if (!isOpen()) return;
    if (btn?.contains(e.target) || end.contains(e.target)) return;
    if (e.target.closest?.('[role="dialog"]')) return;
    set(false);
  });
  doc.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !isOpen()) return;
    set(false);
    btn?.focus();
  });
  return {
    paint(count, attention) {
      if (!top.hasAttribute("data-fold")) {
        if (isOpen()) set(false);
        btn?.remove();
        btn = null;
        return;
      }
      if (!btn) make();
      const tone = attention ? "warn" : "calm";
      if (btn.getAttribute("data-tone") !== tone) {
        btn.setAttribute("data-tone", tone);
        btn.querySelector("svg").outerHTML = icon(
          attention ? "warn" : "status",
        );
      }
      if (btn.getAttribute("data-count") === String(count)) return;
      btn.setAttribute("data-count", String(count));
      const label = kitT(lang(), "kit.chips.label") + " (" + count + ")";
      btn.setAttribute("aria-label", label);
      btn.title = label;
      btn.querySelector(".den-chipfold-n").textContent = String(count);
    },
  };
}

function versionRow(root, top) {
  const chip = top.querySelector("#version-pill");
  const foot = root.querySelector(".den-rail .den-rail-foot");
  let row = root.querySelector(".den-ver-foot");
  if (!chip || !foot || chip.getClientRects().length) {
    row?.remove();
    return;
  }
  if (!row) {
    foot.insertAdjacentHTML(
      "beforeend",
      '<div class="den-rb-foot den-ver-foot"><button type="button" class="den-rb den-rb-in" data-den-version>' +
        icon("releases") +
        '<span class="den-lbl"></span><span class="den-rb-pip" data-den-pip hidden></span></button></div>',
    );
    row = foot.lastElementChild;
    row.querySelector("button").addEventListener("click", () => chip.click());
  }
  const button = row.querySelector("button");
  const text = chip.querySelector(".v-txt")?.textContent || "";
  const label = button.querySelector("span");
  if (label.textContent !== text) label.textContent = text;
  const title = [text, chip.title].filter(Boolean).join(" · ");
  if (button.title !== title) button.title = title;
  const pip = chip.querySelector("#v-pip");
  const unread = !!pip && pip.style.display === "block";
  const dot = button.querySelector("[data-den-pip]");
  if (dot.hidden === unread) dot.hidden = !unread;
}

export function setCrumbTag(btn, text) {
  const value = btn.querySelector(".den-vn");
  let tag = btn.querySelector(".den-vtag");
  if (!text || !value) {
    tag?.remove();
    return;
  }
  if (!tag) {
    tag = btn.ownerDocument.createElement("span");
    tag.className = "den-vtag";
    tag.setAttribute("data-crumb-tag", "");
    value.after(tag);
  }
  tag.textContent = text;
}

export function hydrateShell(root, opts = {}) {
  const lang = () =>
    typeof opts.lang === "function" ? opts.lang() : opts.lang;
  const nav = root.querySelector(".den-rail");
  const railBox = root.querySelector(".den-rail-box");
  const menu = root.querySelector(".den-menu-btn");
  let scrim = null;

  const end = root.querySelector(".den-top .den-end");
  function nameHostChips() {
    if (!end) return;
    for (const c of end.children) {
      const words = (c.textContent || "").replace(/\s+/g, " ").trim();
      const set = c.getAttribute("data-den-named");
      if (set != null) {
        if (
          c.getAttribute("title") !== set ||
          c.getAttribute("aria-label") !== set
        ) {
          c.removeAttribute("data-den-named");
          if (c.getAttribute("title") === set) c.removeAttribute("title");
          if (c.getAttribute("aria-label") === set)
            c.removeAttribute("aria-label");
          continue;
        }
      } else if (c.hasAttribute("aria-label") || c.hasAttribute("title"))
        continue;
      if (!words || set === words) continue;
      c.setAttribute("data-den-named", words);
      c.setAttribute("aria-label", words);
      c.setAttribute("title", words);
    }
  }
  nameHostChips();
  fitScope(root, root.querySelector(".den-top"), lang);
  if (end && typeof MutationObserver === "function")
    new MutationObserver(nameHostChips).observe(end, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["title", "aria-label"],
    });

  function walk() {
    if (!nav) return [];
    const icons =
      document.body &&
      document.body.classList.contains("den-rail-collapsed") &&
      window.innerWidth > 720;
    return all(nav, ".den-ni, button.den-gh").filter(
      (a) =>
        a.getClientRects().length > 0 &&
        !(icons && a.classList.contains("den-gh")),
    );
  }
  function rove() {
    if (!nav) return;
    const items = all(nav, ".den-ni, button.den-gh");
    const links = walk().filter((a) => a.classList.contains("den-ni"));
    let stop = null;
    for (const a of links)
      if (a.getAttribute("aria-current") === "page") stop = a;
    if (!stop) stop = links[0];
    for (const a of items) a.tabIndex = a === stop ? 0 : -1;
  }

  const footRo =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(() => padFoot())
      : null;
  function padFoot() {
    const f = nav && nav.querySelector(".den-rail-foot");
    if (!nav) return;
    if (f) nav.style.setProperty("--den-rail-foot-h", f.offsetHeight + "px");
    else nav.style.removeProperty("--den-rail-foot-h");
  }
  function watchFoot() {
    if (!nav) return;
    if (footRo) footRo.disconnect();
    const f = nav.querySelector(".den-rail-foot");
    if (f && footRo) footRo.observe(f);
    padFoot();
  }
  watchFoot();

  let lastHtml = null;
  function paint(html, force) {
    if (!nav || (!force && html === lastHtml)) return false;
    const active = document.activeElement;
    const keep =
      active && nav.contains(active) && active.dataset
        ? active.dataset.nav
        : null;
    lastHtml = html;
    nav.innerHTML = html;
    watchFoot();
    if (folds) folds.apply();
    rove();
    if (keep) {
      const again = nav.querySelector('[data-nav="' + keep + '"]');
      if (again) {
        again.tabIndex = 0;
        again.focus();
      }
    }
    return true;
  }

  function setCollapsed(on) {
    if (document.body)
      document.body.classList.toggle("den-rail-collapsed", !!on);
  }

  function unpin(pinId) {
    const pins = all(nav, ".den-ni[data-pin]");
    const at = pins.findIndex((p) => p.dataset.pin === pinId);
    const to = at < 0 ? null : pins[at + 1] || pins[at - 1] || null;
    const toNav = to ? to.dataset.nav : null;
    if (opts.onUnpin) opts.onUnpin(pinId);
    const dest =
      (toNav && nav.querySelector('[data-nav="' + toNav + '"]')) ||
      nav.querySelector(".den-ni");
    if (!dest) return;
    for (const a of all(nav, ".den-ni")) a.tabIndex = a === dest ? 0 : -1;
    dest.focus();
  }

  function drawerOpen() {
    return document.body.classList.contains("den-rail-open");
  }
  function inertEls() {
    if (opts.inert) return opts.inert();
    return [
      root.querySelector(".den-top"),
      document.getElementById("den-content"),
    ];
  }
  function setInert(on) {
    for (const el of inertEls()) {
      if (!el) continue;
      if (on) el.setAttribute("inert", "");
      else el.removeAttribute("inert");
    }
  }
  function armSlide() {
    document.body.classList.add("den-rail-moved");
  }
  function openDrawer() {
    armSlide();
    document.body.classList.add("den-rail-open");
    if (menu) menu.setAttribute("aria-expanded", "true");
    railBox.setAttribute("role", "dialog");
    railBox.setAttribute("aria-modal", "true");
    railBox.setAttribute("aria-label", kitT(lang(), "kit.pages"));
    if (nav && !nav.querySelector(".den-rb-drawer"))
      (nav.querySelector(".den-rail-foot") || nav).insertAdjacentHTML(
        "beforeend",
        '<div class="den-rb-foot den-rb-drawer" data-den-drawer-report>' +
          reportButtonHtml({ inFoot: true, lang: lang() }) +
          "</div>",
      );
    if (!scrim) {
      scrim = document.createElement("div");
      scrim.className = "den-scrim";
      scrim.addEventListener("click", () => closeDrawer(true));
    }
    document.body.appendChild(scrim);
    setInert(true);
    const stop =
      nav.querySelector('.den-ni[aria-current="page"]') ||
      nav.querySelector('.den-ni[tabindex="0"]') ||
      nav.querySelector(".den-ni");
    if (stop) stop.focus();
  }
  function closeDrawer(refocus) {
    if (!drawerOpen()) return;
    armSlide();
    document.body.classList.remove("den-rail-open");
    if (menu) menu.setAttribute("aria-expanded", "false");
    railBox.removeAttribute("role");
    railBox.removeAttribute("aria-modal");
    railBox.removeAttribute("aria-label");
    nav?.querySelector(".den-rb-drawer")?.remove();
    if (scrim) scrim.remove();
    setInert(false);
    if (refocus && menu) menu.focus();
  }

  if (nav) {
    nav.addEventListener("keydown", (e) => {
      if (e.key === "Tab" && drawerOpen()) {
        e.preventDefault();
        return;
      }
      const links = walk();
      const i = links.indexOf(document.activeElement);
      if (i < 0) return;
      const pages = links.filter((a) => a.classList.contains("den-ni"));
      const pinId =
        links[i].dataset && links[i].dataset.pin ? links[i].dataset.pin : null;
      if (pinId && (e.key === "Delete" || e.key === "Backspace")) {
        e.preventDefault();
        unpin(pinId);
        return;
      }
      const next =
        e.key === "ArrowDown"
          ? (i + 1) % links.length
          : e.key === "ArrowUp"
            ? (i - 1 + links.length) % links.length
            : e.key === "Home"
              ? links.indexOf(pages[0])
              : e.key === "End"
                ? links.indexOf(pages[pages.length - 1])
                : -1;
      if (next < 0) return;
      e.preventDefault();
      links[i].tabIndex = -1;
      links[next].tabIndex = 0;
      links[next].focus();
    });
    nav.addEventListener("click", (e) => {
      const c =
        e.target && e.target.closest
          ? e.target.closest('[data-act="collapse"]')
          : null;
      if (!c) return;
      const next = !document.body.classList.contains("den-rail-collapsed");
      if (opts.onCollapse) opts.onCollapse(next);
      else setCollapsed(next);
    });
  }
  if (menu)
    menu.addEventListener("click", () => {
      if (drawerOpen()) closeDrawer(true);
      else openDrawer();
    });
  document.addEventListener("keydown", (e) => {
    if (
      e.key === "Escape" &&
      drawerOpen() &&
      !(opts.menuOpen && opts.menuOpen())
    ) {
      e.preventDefault();
      closeDrawer(true);
    }
  });
  window.addEventListener("resize", () => {
    if (drawerOpen() && window.innerWidth > 720) closeDrawer(false);
  });

  const folds =
    nav && opts.folds !== false
      ? hydrateRailFolds(nav, {
          lang,
          ...(opts.folds && typeof opts.folds === "object"
            ? { store: opts.folds }
            : {}),
        })
      : null;
  rove();
  return {
    nav,
    rove,
    paint,
    folds,
    setCollapsed,
    unpin,
    openDrawer,
    closeDrawer,
    drawerOpen,
    syncPinToggles: (r, isPinned) => syncPinToggles(r, isPinned, lang()),
  };
}

const ITEMS = '[role="menuitem"], a[href], button:not([disabled])';

function filterMenu(menu, text) {
  const want = String(text || "")
    .trim()
    .toLowerCase();
  let shown = 0;
  for (const el of all(menu, ".den-mi")) {
    el.hidden = !!want && !el.textContent.toLowerCase().includes(want);
    if (!el.hidden) shown++;
  }
  const none = menu.querySelector(".den-mnone");
  if (none) none.hidden = shown > 0;
}

function filterKey(e, menu, field, close) {
  const list = all(menu, ".den-mi").filter((el) => !el.hidden);
  if (e.target === field) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const to = e.key === "ArrowDown" ? list[0] : list[list.length - 1];
      if (to) to.focus();
    } else if (e.key === "Enter") {
      if (list[0]) list[0].click();
    } else if (e.key === "Escape") {
      if (field.value) {
        field.value = "";
        filterMenu(menu, "");
      } else close(true);
    } else if (e.key === "Tab") {
      close(false);
      return true;
    } else return true;
    e.preventDefault();
    e.stopPropagation();
    return true;
  }
  if (e.key === "ArrowUp" && list[0] === e.target) {
    e.preventDefault();
    e.stopPropagation();
    field.focus();
    return true;
  }
  return false;
}

export function attachMenuFilter(menu, o = {}) {
  if (!menu || !menuHasFilter(o.filter, all(menu, ".den-mi").length))
    return null;
  if (!menu.id) menu.id = "den-menu";
  const parts = menuFilterParts(menu.id, o.label, o.lang);
  const list = document.createElement("div");
  list.className = "den-mlist";
  list.id = menu.id + "-list";
  list.setAttribute("role", menu.getAttribute("role") || "menu");
  for (const a of ["aria-label", "aria-labelledby"])
    if (menu.hasAttribute(a)) {
      list.setAttribute(a, menu.getAttribute(a));
      menu.removeAttribute(a);
    }
  menu.removeAttribute("role");
  while (menu.firstChild) list.appendChild(menu.firstChild);
  menu.appendChild(list);
  menu.insertAdjacentHTML("afterbegin", parts[0]);
  menu.insertAdjacentHTML("beforeend", parts[1]);
  const field = menu.querySelector("input.den-mfilter");
  const close = (refocus) => {
    if (o.onClose) o.onClose(refocus);
  };
  field.addEventListener("input", () => filterMenu(menu, field.value));
  menu.addEventListener(
    "keydown",
    (e) => {
      filterKey(e, menu, field, close);
    },
    true,
  );
  return field;
}

export function withOrgMenu(kind, menu, host, orgs, orgWord) {
  const top = host.querySelector(".den-top");
  const org = host.ownerDocument.getElementById("org-crumb");
  if (kind !== "ws" || !menu) return menu;
  if (!top.hasAttribute("data-onerow") || !org || org.hidden) return menu;
  const head = orgs
    ? orgs.items
    : [
        { heading: orgWord },
        { note: org.querySelector(".den-org-name").textContent, org: true },
      ];
  return { label: menu.label, items: head.concat([{ hr: true }], menu.items) };
}

export function hydrateScope(root, opts = {}) {
  let open = null;
  const menuOf = (btn) => {
    const id = btn.getAttribute("aria-controls");
    return id ? document.getElementById(id) : null;
  };
  const items = (menu) => all(menu, ITEMS).filter((el) => !el.hidden);
  const fieldOf = (menu) => menu.querySelector("input.den-mfilter");
  function close(refocus) {
    if (!open) return;
    const { btn, menu } = open;
    open = null;
    menu.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    if (refocus) focusBack(btn);
  }
  function show(btn, at) {
    const menu = menuOf(btn);
    if (!menu) return;
    if (open && open.btn !== btn) close(false);
    const group = btn.closest(".den-scope");
    const x = group
      ? btn.getBoundingClientRect().left - group.getBoundingClientRect().left
      : 0;
    menu.style.setProperty("--den-menu-x", Math.round(x) + "px");
    menu.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    open = { btn, menu };
    const field = fieldOf(menu);
    if (field) {
      field.value = "";
      filterMenu(menu, "");
      field.focus();
      return;
    }
    const list = items(menu);
    if (at === "first" && list[0]) list[0].focus();
    else if (at === "last" && list.length) list[list.length - 1].focus();
  }
  root.addEventListener("click", (e) => {
    const btn =
      e.target && e.target.closest ? e.target.closest(".den-scope-btn") : null;
    if (!btn || !root.contains(btn)) return;
    if (!menuOf(btn)) {
      if (opts.onOpen) opts.onOpen(btn.dataset.scope, btn);
      return;
    }
    if (open && open.btn === btn) return close(false);
    show(btn, e.detail === 0 ? "first" : null);
  });
  root.addEventListener("keydown", (e) => {
    const t = e.target;
    const btn = t && t.closest ? t.closest(".den-scope-btn") : null;
    if (btn && menuOf(btn) && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      show(btn, e.key === "ArrowDown" ? "first" : "last");
      return;
    }
    if (!open || !open.menu.contains(t)) return;
    const list = items(open.menu);
    const field = fieldOf(open.menu);
    if (field && filterKey(e, open.menu, field, close)) return;
    const i = list.indexOf(t);
    let next = -1;
    if (e.key === "ArrowDown") next = (i + 1) % list.length;
    else if (e.key === "ArrowUp") next = (i - 1 + list.length) % list.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = list.length - 1;
    else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
      return;
    } else if (e.key === "Tab") close(false);
    if (next < 0 || !list.length) return;
    e.preventDefault();
    list[next].focus();
  });
  root.addEventListener("input", (e) => {
    const t = e.target;
    if (open && t && t.matches && t.matches("input.den-mfilter"))
      filterMenu(open.menu, t.value);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && open && !e.defaultPrevented) {
      e.preventDefault();
      close(true);
    }
  });
  document.addEventListener("pointerdown", (e) => {
    if (!open) return;
    if (open.menu.contains(e.target) || open.btn.contains(e.target)) return;
    close(false);
  });
  return { close: () => close(false), isOpen: () => !!open };
}

export function hydrateSearch(btn, opts = {}) {
  if (!btn) return { activate() {}, destroy() {} };
  function activate(via, e) {
    btn.dispatchEvent(
      new CustomEvent("den-ui:search", { bubbles: true, detail: { via } }),
    );
    if (opts.onActivate) opts.onActivate(via, e);
  }
  const onClick = (e) => activate("click", e);
  const onKey = (e) => {
    if (
      (e.metaKey || e.ctrlKey) &&
      !e.altKey &&
      (e.key === "k" || e.key === "K" || e.code === "KeyK")
    ) {
      e.preventDefault();
      activate("key", e);
    }
  };
  btn.addEventListener("click", onClick);
  if (opts.keys !== false) document.addEventListener("keydown", onKey);
  return {
    activate: (via) => activate(via || "call"),
    destroy() {
      btn.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    },
  };
}

/**
 * Issue 1024: what a bell row is known by, across repaints.
 * @param {Node} n
 */
function rowKey(n) {
  if (n.nodeType !== 1) return "";
  const el = /** @type {Element} */ (n);
  for (const a of ["data-ap-row", "data-go-row", "data-id", "id"]) {
    const v = el.getAttribute(a);
    if (v) return `${a}=${v}`;
  }
  return "";
}

/**
 * Issue 1024: what a container (a section) is known by: it is matched by
 * it, and patched inside, never replaced whole.
 * @param {Node} n
 */
function boxKey(n) {
  if (n.nodeType !== 1) return "";
  const el = /** @type {Element} */ (n);
  return el.getAttribute("data-sec") ?? el.getAttribute("data-scope") ?? "";
}

/**
 * Issue 1024: makes `live`'s children match `next`'s, keeping every node
 * that is unchanged. A keyed node (a row, by rowKey) whose content changed
 * is replaced whole; an unkeyed element with the same tag keeps its
 * element, takes the new attributes and is patched inside. So a repaint
 * never swaps an unchanged row's buttons under the pointer or the finger,
 * and a focused button keeps its focus.
 * @param {Element} live
 * @param {Element} next
 */
export function patchChildren(live, next) {
  const keyed = new Map();
  for (const c of live.childNodes) {
    const k = rowKey(c);
    if (k && !keyed.has(k)) keyed.set(k, c);
  }
  const used = new Set();
  let cursor = live.firstChild;
  for (const want of [...next.childNodes]) {
    const k = rowKey(want);
    let keep = null;
    if (k) {
      const old = keyed.get(k);
      if (old && !used.has(old) && old.isEqualNode(want)) keep = old;
    } else {
      for (const c of live.childNodes)
        if (
          !used.has(c) &&
          !rowKey(c) &&
          c.nodeType === want.nodeType &&
          c.nodeName === want.nodeName &&
          boxKey(c) === boxKey(want)
        ) {
          keep = c;
          break;
        }
      if (keep && !keep.isEqualNode(want)) {
        if (want.nodeType === 1) {
          for (const a of [...keep.attributes])
            if (!want.hasAttribute(a.name)) keep.removeAttribute(a.name);
          for (const a of [...want.attributes])
            if (keep.getAttribute(a.name) !== a.value)
              keep.setAttribute(a.name, a.value);
          patchChildren(keep, want);
        } else keep.nodeValue = want.nodeValue;
      }
    }
    const node = keep ?? want;
    used.add(node);
    if (node === cursor) cursor = cursor.nextSibling;
    else live.insertBefore(node, cursor);
  }
  for (const c of [...live.childNodes]) if (!used.has(c)) c.remove();
}

const ROW_CONTROLS =
  'a[href], button, input, select, textarea, label, summary, [role="button"], [contenteditable="true"]';

export function clickLike(a, e) {
  const { button, metaKey, ctrlKey, shiftKey, altKey } = e;
  if (!(button > 0 || metaKey || ctrlKey || shiftKey || altKey)) {
    a.click();
    return;
  }
  a.addEventListener("click", (ev) => ev.preventDefault(), { once: true });
  const init = { button, metaKey, ctrlKey, shiftKey, altKey };
  a.dispatchEvent(
    new MouseEvent("click", { ...init, bubbles: true, cancelable: true }),
  );
  window.open(a.href, "_blank", "noopener,noreferrer");
}

/**
 * Issue 420: a click anywhere on a row (`rowSelector`, under `root`)
 * clicks the row's first link, as a click on the link would. A click on
 * the row's own controls is theirs alone. A row with no link does nothing.
 * @param {Element} root
 * @param {string} rowSelector
 * @returns {() => void} unwires it
 */
export function wireRowOpens(root, rowSelector) {
  /** @param {Event} e */
  const onClick = (e) => {
    const t = /** @type {Element | null} */ (e.target);
    if (!t || !t.closest) return;
    const row = t.closest(rowSelector);
    if (!row || !root.contains(row)) return;
    const inner = t.closest(ROW_CONTROLS);
    if (inner && row.contains(inner)) return;
    const a = /** @type {HTMLElement | null} */ (row.querySelector("a[href]"));
    if (a) clickLike(a, e);
  };
  root.addEventListener("click", onClick);
  return () => root.removeEventListener("click", onClick);
}

export function hydrateBell(btn, opts = {}) {
  const lang = () =>
    typeof opts.lang === "function" ? opts.lang() : opts.lang;
  const val = (v) => (typeof v === "function" ? v() : v);
  const pop = document.createElement("div");
  pop.className = "den-bell-pop";
  pop.id = opts.id || "den-bell-pop";
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-labelledby", opts.titleId || "den-bell-h");
  pop.tabIndex = -1;
  pop.hidden = true;
  document.body.appendChild(pop);
  btn.setAttribute("aria-controls", pop.id);
  const word = btn.getAttribute("title") || kitT(lang(), "kit.bell");

  function paint() {
    const own = opts.panel ? opts.panel() : null;
    const next = document.createElement("div");
    next.innerHTML =
      typeof own === "string"
        ? own
        : bellPanelHtml({
            lang: lang(),
            title: opts.title,
            titleId: opts.titleId,
            items: val(opts.items) || [],
            empty: opts.empty,
            foot: val(opts.foot) || "",
            ...(own || {}),
          });
    patchChildren(pop, next);
  }
  const isOpen = () => !pop.hidden;
  function open() {
    if (isOpen()) return;
    paint();
    pop.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    if (opts.onOpen) opts.onOpen();
    const first = pop.querySelector("a[href], button:not([disabled])");
    (first || pop).focus();
  }
  function close(focus = true) {
    if (!isOpen()) return;
    pop.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    if (opts.onClose) opts.onClose();
    if (focus) focusBack(btn);
  }
  function setCount(n) {
    const c = Number(n) || 0;
    const badge = btn.querySelector(".den-bell-n");
    if (badge) {
      badge.hidden = c <= 0;
      badge.textContent = c <= 0 ? "0" : bellCount(c);
    }
    btn.setAttribute(
      "aria-label",
      c > 0 ? kitT(lang(), "kit.bell.n", { n: c }) : word,
    );
  }
  wireRowOpens(pop, ".den-bell-row");
  btn.addEventListener("click", () => (isOpen() ? close() : open()));
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !isOpen()) return;
    for (const dlg of document.querySelectorAll("dialog[open]"))
      if (!dlg.contains(pop)) return;
    if (opts.onEscape && opts.onEscape(e) === true) return;
    e.preventDefault();
    close(true);
  });
  document.addEventListener("pointerdown", (e) => {
    if (isOpen() && !pop.contains(e.target) && !btn.contains(e.target))
      close(false);
  });
  return { el: pop, open, close, isOpen, paint, setCount };
}

export function hydrateAccount(root, opts = {}) {
  const lang = () =>
    typeof opts.lang === "function" ? opts.lang() : opts.lang;
  let menu;
  if (opts.menu) {
    const sel = '[data-den-account][aria-haspopup="menu"]';
    const at = (e) =>
      e.target && e.target.closest ? e.target.closest(sel) : null;
    menu = popMenu(null, {
      delegated: true,
      id: "den-account",
      label: () => "",
      html: () => accountMenuHtml({ lang: lang(), ...(opts.menu() || {}) }),
      onPick: opts.onPick,
      onSubmit: opts.onSubmit,
    });
    root.addEventListener("click", (e) => {
      const b = at(e);
      if (b && root.contains(b)) menu.toggle(b, null);
    });
  }
  root.addEventListener("click", (e) => {
    const a =
      e.target && e.target.closest
        ? e.target.closest('[data-den-account][data-act="account"]')
        : null;
    if (!a || !root.contains(a)) return;
    if (opts.onAction) opts.onAction(e);
  });
  return menu;
}

const TOP_MARGIN = 8;

export function hydrateAppearance(btn, opts = {}) {
  const lang = () =>
    typeof opts.lang === "function" ? opts.lang() : opts.lang;
  btn.denAppearance = opts.menu;
  return popMenu(btn, {
    id: "appearance-btn",
    label: () => kitT(lang(), "kit.appearance"),
    html: () =>
      appearanceMenuHtml({
        lang: lang(),
        ...((opts.menu ? opts.menu() : null) || {}),
      }),
    onPick: opts.onPick,
  });
}

export function hydratePageMenu(btn, opts = {}) {
  const lang = () =>
    typeof opts.lang === "function" ? opts.lang() : opts.lang;
  const list = () =>
    (typeof opts.items === "function" ? opts.items() : opts.items) || [];
  let shown = [];
  return popMenu(btn, {
    id: "den-pmenu",
    cls: "den-pmenu",
    label: () => kitT(lang(), "kit.pmenu.more"),
    html: () => {
      shown = list();
      return pageMenuHtml({ id: btn.id, items: shown, lang: lang() });
    },
    onPick: (kind, value) => {
      if (kind !== "page") return;
      const item = shown.find((it) => it && !it.hr && String(it.id) === value);
      if (!item || item.disabled) return;
      if (typeof item.onSelect === "function") item.onSelect(item);
      else if (opts.onSelect) opts.onSelect(item.id, item);
    },
  });
}

function popMenu(el, o) {
  let btn = el;
  let pop = null;
  const rows = () => (pop ? all(pop, ".den-mi") : []);
  const isOpen = () => !!pop;
  function close(refocus) {
    if (!pop) return;
    pop.remove();
    pop = null;
    btn.setAttribute("aria-expanded", "false");
    btn.removeAttribute("aria-controls");
    if (refocus) focusBack(btn);
  }
  function place() {
    const r = btn.getBoundingClientRect();
    const gap = 6;
    const w = pop.offsetWidth;
    let h = pop.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const below = vh - r.bottom - gap - TOP_MARGIN;
    const above = r.top - gap - TOP_MARGIN;
    const up = h > below && above > below;
    const room = Math.max(80, up ? above : below);
    if (h > room) {
      pop.style.setProperty("max-height", room + "px");
      h = room;
    }
    const top = up ? r.top - gap - h : r.bottom + gap;
    const left = Math.max(TOP_MARGIN, Math.min(r.left, vw - w - TOP_MARGIN));
    pop.style.setProperty("top", Math.max(TOP_MARGIN, top) + "px");
    pop.style.setProperty("left", left + "px");
  }
  function open(at, from) {
    if (pop) return;
    if (from) btn = from;
    pop = document.createElement("div");
    pop.className = "den-pop den-um" + (o.cls ? " " + o.cls : "");
    pop.tabIndex = -1;
    pop.id = (btn.id || o.id) + "-menu";
    pop.setAttribute("role", "menu");
    pop.setAttribute("aria-label", btn.getAttribute("aria-label") || o.label());
    pop.innerHTML = o.html();
    document.body.appendChild(pop);
    btn.setAttribute("aria-expanded", "true");
    btn.setAttribute("aria-controls", pop.id);
    place();
    pop.addEventListener("click", (e) => {
      const row =
        e.target && e.target.closest ? e.target.closest(".den-mi") : null;
      if (!row || row.type === "submit") return;
      if (row.getAttribute("aria-disabled") === "true") {
        e.preventDefault();
        return;
      }
      const kind = row.dataset.kind;
      const value = row.dataset.value;
      if (row.tagName !== "A") e.preventDefault();
      close(true);
      if (o.onPick) o.onPick(kind, value == null ? null : value, row);
    });
    pop.addEventListener("submit", (e) => {
      if (o.onSubmit) o.onSubmit(e, e.target);
      if (e.defaultPrevented) close(true);
    });
    pop.addEventListener("keydown", (e) => {
      const list = rows();
      const i = list.indexOf(document.activeElement);
      const next =
        e.key === "ArrowDown"
          ? (i + 1) % list.length
          : e.key === "ArrowUp"
            ? (i - 1 + list.length) % list.length
            : e.key === "Home"
              ? 0
              : e.key === "End"
                ? list.length - 1
                : -1;
      if (next >= 0 && list.length) {
        e.preventDefault();
        list[next].focus();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close(true);
      } else if (e.key === "Tab") close(true);
      else if (e.key === " " && list[i] && list[i].tagName === "A") {
        e.preventDefault();
        list[i].click();
      }
    });
    const list = rows();
    const first =
      at === "last"
        ? list[list.length - 1]
        : pop.querySelector('.den-mi[aria-checked="true"]') || list[0];
    if (first) first.focus();
    else pop.focus();
  }
  if (!o.delegated) {
    btn.addEventListener("click", () => (pop ? close(false) : open()));
    btn.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      if (!pop) open(e.key === "ArrowUp" ? "last" : null);
    });
  }
  document.addEventListener("mousedown", (e) => {
    if (!pop) return;
    if (pop.contains(e.target) || btn.contains(e.target)) return;
    close(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && pop && !e.defaultPrevented) {
      e.preventDefault();
      close(true);
    }
  });
  window.addEventListener("resize", () => close(false));
  return {
    open: (from) => open(null, from),
    close: (r) => close(!!r),
    isOpen,
    toggle: (from, at) =>
      pop && btn === from ? close(false) : (close(false), open(at, from)),
  };
}

export function setWaiting(o, root = document) {
  const find = (id) =>
    root.getElementById
      ? root.getElementById(id)
      : root.querySelector("#" + id);
  const id = (o && o.id) || "stale-pill";
  let pill = find(id);
  if (!o) {
    if (pill) pill.style.display = "none";
    return null;
  }
  if (!pill) {
    const chip = find("version-pill");
    if (!chip || !chip.parentNode) return null;
    const box = document.createElement("div");
    box.innerHTML = waitingHtml(o);
    pill = box.firstChild;
    chip.parentNode.insertBefore(pill, chip.nextSibling);
    pill.addEventListener("click", (e) => {
      if (pill._onClick) pill._onClick(e);
    });
  }
  pill._onClick = o.onClick || null;
  pill.style.display = "";
  return pill;
}

export const RAIL_FOLD_KEY = "den.rail.folded";

export function railFoldStore(storage) {
  const box = () => {
    if (storage !== undefined) return storage;
    try {
      return typeof localStorage === "undefined" ? null : localStorage;
    } catch {
      return null;
    }
  };
  return {
    get() {
      try {
        const v = JSON.parse(box()?.getItem(RAIL_FOLD_KEY) || "[]");
        return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
      } catch {
        return [];
      }
    },
    set(ids) {
      try {
        box()?.setItem(RAIL_FOLD_KEY, JSON.stringify(ids));
      } catch {
        /* empty */
      }
    },
  };
}

export function toggleFolded(ids, id) {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

export function foldCount(badges) {
  let n = 0;
  let bad = false;
  for (const b of badges) {
    const v = parseInt(String(b.n), 10);
    if (Number.isFinite(v) && v > 0) n += v;
    if (b.bad) bad = true;
  }
  return { n, bad };
}

const CHEVRON =
  '<svg class="den-gh-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

export function hydrateRailFolds(root, opts = {}) {
  const lang = () =>
    typeof opts.lang === "function" ? opts.lang() : opts.lang;
  const store = opts.store || railFoldStore();
  const load = () => {
    try {
      const v = store.get();
      return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
    } catch {
      return [];
    }
  };
  let ids = load();
  const save = () => {
    try {
      store.set(ids.slice());
    } catch {
      /* empty */
    }
  };

  function sectionOf(group) {
    const label = group.getAttribute("aria-labelledby") || "";
    return label.startsWith("den-gh-") ? label.slice(7) : null;
  }

  function draw(group) {
    const id = sectionOf(group);
    let head = group.querySelector(":scope > .den-gh");
    if (!id || !head) return;
    let body = group.querySelector(":scope > .den-gb");
    if (!body) {
      body = document.createElement("div");
      body.className = "den-gb";
      body.id = "den-gb-" + id;
      for (const el of [...group.children])
        if (el !== head && !el.classList.contains("den-sr")) body.append(el);
      group.append(body);
    }
    if (head.tagName !== "BUTTON") {
      const b = document.createElement("button");
      b.type = "button";
      for (const a of head.attributes) b.setAttribute(a.name, a.value);
      b.setAttribute("data-den-fold", id);
      b.setAttribute("aria-controls", body.id);
      while (head.firstChild) b.append(head.firstChild);
      b.insertAdjacentHTML("beforeend", CHEVRON);
      head.replaceWith(b);
      head = b;
    }
    const folded = ids.includes(id);
    group.toggleAttribute("data-folded", folded);
    head.setAttribute("aria-expanded", folded ? "false" : "true");
    const word = (
      head.querySelector("#den-gh-" + CSS.escape(id)) || head
    ).textContent.trim();
    const c = foldCount(
      [...body.querySelectorAll(".den-bdg")].map((e) => ({
        n: e.textContent,
        bad: e.classList.contains("bad"),
      })),
    );
    const shown = folded && c.n > 0;
    let n = head.querySelector("[data-den-fold-n]");
    if (shown && !n) {
      n = document.createElement("span");
      n.className = "den-bdg";
      n.setAttribute("aria-hidden", "true");
      n.setAttribute("data-den-fold-n", "");
      head.insertBefore(n, head.querySelector(".den-gh-chev"));
    } else if (!shown && n) {
      n.remove();
      n = null;
    }
    if (n) {
      n.textContent = c.n > 99 ? "99+" : String(c.n);
      n.classList.toggle("bad", c.bad);
    }
    head.setAttribute(
      "aria-label",
      shown
        ? c.n > 99
          ? kitT(lang(), "kit.rail.unfoldMany", { section: word })
          : kitT(lang(), "kit.rail.unfoldN", {
              section: word,
              n: n.textContent,
            })
        : kitT(lang(), folded ? "kit.rail.unfold" : "kit.rail.fold", {
            section: word,
          }),
    );
  }

  function apply() {
    ids = load();
    let changed = false;
    for (const g of root.querySelectorAll(".den-rail-group")) {
      const id = sectionOf(g);
      if (id && ids.includes(id) && g.querySelector('[aria-current="page"]')) {
        ids = ids.filter((x) => x !== id);
        changed = true;
      }
      draw(g);
    }
    if (changed) save();
  }

  function onClick(e) {
    const head =
      e.target && e.target.closest ? e.target.closest("[data-den-fold]") : null;
    if (!head || !root.contains(head)) return;
    const group = head.closest(".den-rail-group");
    const id = head.getAttribute("data-den-fold");
    ids = toggleFolded(ids, id);
    save();
    if (group) draw(group);
    if (opts.onChange) opts.onChange(ids.slice());
  }
  root.addEventListener("click", onClick);
  apply();
  root.setAttribute("data-folds", "");
  return {
    apply,
    folded: () => ids.slice(),
    destroy() {
      root.removeEventListener("click", onClick);
      root.removeAttribute("data-folds");
    },
  };
}
