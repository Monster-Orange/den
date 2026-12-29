(function () {
  "use strict";
  var MESSAGES = (window.denMessages = window.denMessages || {});
  var LANGUAGES = [
    { id: "en", name: "English" },
    { id: "ja", name: "日本語" },
    { id: "es", name: "Español" },
  ];
  var lang = (function () {
    var l = (document.documentElement && document.documentElement.lang) || "en";
    return MESSAGES[l] ? l : "en";
  })();
  function has(table, key) {
    return !!table && Object.prototype.hasOwnProperty.call(table, key);
  }
  var pluralRules = null;
  function pluralOf(n) {
    try {
      pluralRules = pluralRules || new Intl.PluralRules(lang);
      return pluralRules.select(n);
    } catch (e) {
      return n === 1 ? "one" : "other";
    }
  }
  function num(n, opts) {
    try {
      return new Intl.NumberFormat(lang, opts).format(n);
    } catch (e) {
      return String(n);
    }
  }
  function lookup(table, key, vars) {
    if (!has(table, key)) return null;
    if (vars && typeof vars.n === "number") {
      var form = key + "." + pluralOf(vars.n);
      if (has(table, form)) return table[form];
    }
    return table[key];
  }
  function t(key, vars) {
    var s = lookup(MESSAGES[lang], key, vars);
    if (s == null && lang !== "en") s = lookup(MESSAGES.en, key, vars);
    if (s == null) s = key;
    return String(s).replace(/\{(\w+)\}/g, function (m, k) {
      if (!vars || vars[k] == null) return m;
      return typeof vars[k] === "number" ? num(vars[k]) : String(vars[k]);
    });
  }

  function apDetailLines(a) {
    var dk = (a && a.detailKeys) || [];
    return ((a && a.details) || []).map(function (l, i) {
      var k = dk[i];
      var v = (k && k.vars) || {}; return k && k.key ? t(k.key, v.settings === "Settings" ? Object.assign({}, v, { settings: t("n.settings") }) : v) : String(l);
    });
  }
  window.denApDetailLines = apDetailLines;

  function tr(key, en, own) {
    if (en == null || en === "") return en;
    if (has(MESSAGES.en, key) && MESSAGES.en[key] === en) return t(key);
    var mine = own && own[lang];
    if (mine && typeof mine[key] === "string" && mine[key]) return mine[key];
    return en;
  }

  function localize(root) {
    var scope = root || document;
    if (!scope.querySelectorAll) return;
    var els = scope.querySelectorAll("[data-t], [data-t-attr]");
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var k = el.getAttribute("data-t");
      if (k && has(MESSAGES.en, k)) el.textContent = t(k);
      var pairs = (el.getAttribute("data-t-attr") || "").split(/\s+/);
      for (var j = 0; j < pairs.length; j++) {
        var m = /^([\w-]+):([\w.-]+)$/.exec(pairs[j]);
        if (m && has(MESSAGES.en, m[2])) el.setAttribute(m[1], t(m[2]));
      }
    }
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", function () {
      localize(document);
    });
  else localize(document);

  var host = document.getElementById("den-shell");
  if (!host || host.dataset.mounted) return;
  host.dataset.mounted = "1";
  var page = host.dataset.page || "";
  var railLit = page;
  if (/^[a-z0-9-]+$/.test(page) && document.body)
    document.body.classList.add("den-page-" + page);

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  var DUI = window.DenUIShell;
  var icon = DUI.icon;

  var GROUPS = [];
  var NAV = [];
  function upsert(list, item) {
    for (var i = 0; i < list.length; i++)
      if (list[i].id === item.id) {
        list[i] = item;
        return;
      }
    list.push(item);
  }
  function byOrder(a, b) {
    return (a.order || 0) - (b.order || 0) || (a.id < b.id ? -1 : 1);
  }
  var ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
  function orderOf(kind, x) {
    if (x.order === undefined) return 100;
    if (typeof x.order === "number" && isFinite(x.order)) return x.order;
    warn(
      kind +
        ' "' +
        x.id +
        '": order must be a number (got ' +
        JSON.stringify(x.order) +
        "); using 100",
    );
    return 100;
  }
  function warn(msg) {
    if (typeof console !== "undefined" && console.warn)
      console.warn("denShell: " + msg);
  }
  function hasGroup(id) {
    for (var i = 0; i < GROUPS.length; i++)
      if (GROUPS[i].id === id) return true;
    return false;
  }
  function registerGroup(g) {
    if (!g || !ID.test(g.id || "")) throw new Error("group needs an id");
    upsert(GROUPS, {
      id: g.id,
      label: g.label || g.id,
      order: orderOf("group", g),
      from: g.from || null,
    });
    renderRail();
  }
  function registerNav(n) {
    if (!n || !ID.test(n.id || "") || !n.href || !n.group)
      throw new Error("a page needs an id, an href and a group");
    upsert(NAV, {
      id: n.id,
      label: n.label || n.id,
      tip: typeof n.tip === "string" ? n.tip : "",
      icon: n.icon || "page",
      group: n.group,
      order: orderOf("nav", n),
      href: n.href,
      badge: typeof n.badge === "function" ? n.badge : null,
      when: typeof n.when === "function" ? n.when : null,
      keywords: Array.isArray(n.keywords) ? n.keywords.map(String) : [],
      from: n.from || null,
    });
    checkOrphansSoon();
    renderRail();
  }

  var settled = false;
  var orphanTimer = null;
  var warnedOrphan = {};
  function checkOrphansSoon() {
    if (!settled || orphanTimer) return;
    orphanTimer = setTimeout(function () {
      orphanTimer = null;
      checkOrphans();
    }, 0);
  }
  function checkOrphans() {
    NAV.forEach(function (n) {
      var key = "nav:" + n.id + ":" + n.group;
      if (hasGroup(n.group) || warnedOrphan[key]) return;
      warnedOrphan[key] = true;
      warn(
        'nav "' +
          n.id +
          '": group "' +
          n.group +
          '" is not registered; the page shows once it is',
      );
    });
    SETTING_ROWS.forEach(function (r) {
      var key = "setting:" + r.id + ":" + r.category;
      if (hasCategory(r.category) || warnedOrphan[key]) return;
      warnedOrphan[key] = true;
      warn(
        'setting "' +
          r.id +
          '": category "' +
          r.category +
          '" is not registered; the row shows once it is',
      );
    });
  }

  var SETTING_CATS = [];
  var SETTING_ROWS = [];
  var SETTING_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
  var SCOPES = ["user", "workspace", "distribution"];
  function hasCategory(id) {
    for (var i = 0; i < SETTING_CATS.length; i++)
      if (SETTING_CATS[i].id === id) return true;
    return false;
  }
  function settingsChanged() {
    try {
      window.dispatchEvent(new CustomEvent("den:settings"));
    } catch (e) {
      /* empty */
    }
  }
  function registerSettingsCategory(c) {
    if (!c || !ID.test(c.id || ""))
      throw new Error("a settings category needs an id");
    upsert(SETTING_CATS, {
      id: c.id,
      label: c.label || c.id,
      order: orderOf("settings category", c),
      description: c.description || "",
      level: typeof c.level === "string" ? c.level : null,
      from: c.from || null,
    });
    settingsChanged();
  }
  function registerSetting(r) {
    if (!r || !SETTING_ID.test(r.id || "") || !r.category || !r.label)
      throw new Error(
        'setting "' +
          (r && r.id) +
          '": a setting needs an id ([A-Za-z0-9._-]), a category and a label',
      );
    var scope = r.scope || "user";
    if (SCOPES.indexOf(scope) < 0)
      throw new Error(
        'setting "' + r.id + '": scope must be user, workspace or distribution',
      );
    if (typeof r.read !== "function")
      throw new Error('setting "' + r.id + '" needs read(ctx)');
    if (scope === "distribution" && r.write)
      throw new Error(
        'setting "' +
          r.id +
          '": a distribution setting is read-only (no write)',
      );
    upsert(SETTING_ROWS, {
      id: r.id,
      category: r.category,
      label: r.label,
      description: r.description || "",
      keywords: Array.isArray(r.keywords) ? r.keywords.slice() : [],
      scope: scope,
      control: r.control || { type: "readonly" },
      read: r.read,
      write: typeof r.write === "function" ? r.write : null,
      keys: Array.isArray(r.keys) ? r.keys.slice() : [],
      order: orderOf("setting", r),
      from: r.from || null,
      helpInControl: r.helpInControl === true,
      account: typeof r.account === "string" ? r.account : null,
      shell: typeof r.shell === "function" ? r.shell : null,
      act: typeof r.act === "function" ? r.act : null,
    });
    settingCommand(r);
    checkOrphansSoon();
    settingsChanged();
  }

  var COMMANDS = [];
  function registerCommand(c) {
    if (!c || typeof c.id !== "string" || !c.id || typeof c.run !== "function")
      throw new Error("a command needs an id and a run()");
    if (c.label == null)
      throw new Error('command "' + c.id + '" needs a label');
    upsert(COMMANDS, {
      id: c.id,
      label: c.label,
      keywords: Array.isArray(c.keywords)
        ? c.keywords.slice()
        : c.keywords
          ? [String(c.keywords)]
          : [],
      kind: typeof c.kind === "string" && c.kind ? c.kind : "action",
      run: c.run,
      href: typeof c.href === "string" && c.href ? c.href : undefined,
      from: c.from || null,
    });
  }
  function unregisterCommand(id) {
    for (var i = COMMANDS.length - 1; i >= 0; i--)
      if (COMMANDS[i].id === id) COMMANDS.splice(i, 1);
  }
  function settingCommand(r) {
    var cat = r.category;
    var key = "set." + r.id;
    var pane = typeof r.account === "string" ? r.account : null;
    var href = pane
      ? "/?account=" + encodeURIComponent(pane)
      : "/?settings=" + encodeURIComponent(cat);
    registerCommand({
      id: "setting:" + r.id,
      label:
        has(MESSAGES.en, key) && MESSAGES.en[key] === r.label
          ? function () {
              return t(key);
            }
          : r.label,
      keywords: (Array.isArray(r.keywords) ? r.keywords : []).concat(
        pane ? [cat, "account"] : [cat, "settings"],
      ),
      kind: "setting",
      href: href,
      run: function () {
        var open = window.denShell && window.denShell.openAccount;
        var openS = window.denShell && window.denShell.openSettings;
        if (pane && typeof open === "function") open(pane);
        else if (!pane && typeof openS === "function") openS(cat);
        else location.assign(href);
      },
      from: r.from || null,
    });
  }
  function commands() {
    return COMMANDS.map(function (c) {
      var label = c.label;
      if (typeof label === "function") {
        try {
          label = label();
        } catch (e) {
          label = c.id;
        }
      }
      return {
        id: c.id,
        label: String(label),
        keywords: c.keywords.slice(),
        kind: c.kind,
        run: c.run,
        href: c.href,
        from: c.from,
      };
    });
  }

  var LS = "__DEN_CLI__-shell";
  var state = {
    health: {},
    down: 0,
    openLogs: 0,
    helpersRunning: 0,
    agentsNeedYou: 0,
    coachNew: 0,
    hub: null,
    pins: [],
    collapsed: false,
    hidden: [],
    order: [],
    folded: [],
    dock: false,
    dockHeight: 0,
    edge: null,
    features: { verify: false, releases: false },
    identity: null,
    pinUrls: {},
    pinOff: {},
    svpOpen: null,
    pinList: [],
    pinProject: null,
    pinImplicit: false,
    pinsLoaded: false,
    pinViewKnown: false,
  };
  var unplacedPins = [];
  try {
    var cached = JSON.parse(localStorage.getItem(LS) || "{}");
    if (typeof cached.edge === "boolean") state.edge = cached.edge;
    if (Array.isArray(cached.pins)) state.pinList = pinTuples(cached.pins);
    state.collapsed = cached.collapsed === true;
    if (Array.isArray(cached.hidden)) state.hidden = cached.hidden;
    if (Array.isArray(cached.order)) state.order = cached.order;
    if (Array.isArray(cached.folded)) state.folded = cached.folded;
    state.dock = cached.dock === true;
    if (typeof cached.dockHeight === "number")
      state.dockHeight = cached.dockHeight;
  } catch (e) {
    /* empty */
  }
  function remember() {
    try {
      localStorage.setItem(
        LS,
        JSON.stringify({
          pins: state.pinList,
          collapsed: state.collapsed,
          hidden: state.hidden,
          order: state.order,
          folded: state.folded,
          dock: state.dock,
          dockHeight: state.dockHeight,
          edge: state.edge,
        }),
      );
    } catch (e) {
      /* empty */
    }
  }
  function setState(partial) {
    var before = JSON.stringify([
      state.pins,
      state.pinProject,
      state.pinImplicit,
    ]);
    for (var k in partial)
      if (Object.prototype.hasOwnProperty.call(partial, k))
        state[k] = partial[k];
    if (partial && partial.pins !== undefined && partial.pinList === undefined)
      state.pinList = pinsForView(ids(partial.pins));
    state.pins = pinsInView();
    applyState();
    renderRail();
    if (
      JSON.stringify([state.pins, state.pinProject, state.pinImplicit]) !==
      before
    )
      pinsChanged();
  }
  function pinsChanged() {
    if (typeof window.dispatchEvent !== "function") return;
    var detail = { pins: state.pins.slice() };
    var ev;
    try {
      ev = new CustomEvent("den:pins", { detail: detail });
    } catch (e) {
      return;
    }
    window.dispatchEvent(ev);
  }
  if (typeof window.addEventListener === "function")
    window.addEventListener("den:pins", function () {
      pinToggles(document);
    });
  function pinToggles(root) {
    DUI.syncPinToggles(root, isPinned, lang);
  }
  var editedPrefs = {}, kept = function (k, v) { return editedPrefs[k] ? state[k] : v; };
  function saveShell(patch) { for (var k in patch) editedPrefs[k] = true;
    remember();
    if (typeof fetch !== "function") return Promise.resolve();
    // busy-ok: pins and the rail's fold save in the background; the page shows them at once
    return fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shell: patch }),
    })
      .then(function (r) {
        return r && r.ok !== false;
      })
      .catch(function () {
        return false;
      });
  }
  function pinTuples(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (p) {
      var pin =
        typeof p === "string"
          ? { item: p, project: null }
          : p && typeof p.item === "string"
            ? {
                item: p.item,
                project: typeof p.project === "string" ? p.project : null,
              }
            : null;
      if (!pin) return;
      for (var i = 0; i < out.length; i++)
        if (out[i].item === pin.item && out[i].project === pin.project) return;
      out.push(pin);
    });
    return out;
  }
  function inView(p) {
    return (
      state.pinProject === null ||
      p.project === state.pinProject ||
      (state.pinImplicit && p.project === null)
    );
  }
  function pinFor() {
    return state.pinImplicit ? null : state.pinProject;
  }
  function pinsInView() {
    var out = [];
    state.pinList.forEach(function (p) {
      if (inView(p) && out.indexOf(p.item) < 0) out.push(p.item);
    });
    return out;
  }
  function pinsForView(items) {
    var view = [];
    items.forEach(function (item) {
      var mine = state.pinList.filter(function (p) {
        return inView(p) && p.item === item;
      });
      view = view.concat(
        mine.length ? mine : [{ item: item, project: pinFor() }],
      );
    });
    var out = [];
    state.pinList.forEach(function (p) {
      if (!inView(p)) out.push(p);
      else if (view.length) out.push(view.shift());
    });
    return pinTuples(out.concat(view));
  }
  function isPinned(id) {
    return state.pins.indexOf(id) >= 0;
  }
  function placePins() {
    var made = unplacedPins;
    unplacedPins = [];
    if (pinFor() === null || !made.length) return;
    var moved = false;
    var list = state.pinList.map(function (p) {
      var mine = made.some(function (m) {
        return m.item === p.item && p.project === null;
      });
      if (!mine) return p;
      moved = true;
      return { item: p.item, project: pinFor() };
    });
    if (!moved) return;
    setState({ pinList: pinTuples(list) });
    savePins();
  }
  function savePins() {
    return saveShell({ pins: state.pinList });
  }
  function pin(id) {
    if (isPinned(id)) return;
    var made = { item: id, project: pinFor() };
    if (!state.pinViewKnown) unplacedPins.push(made);
    setState({ pinList: state.pinList.concat([made]) });
    savePins();
    toast(t("toast.pinned", { s: id }));
  }
  function unpin(id) {
    if (!isPinned(id)) return;
    var was = state.pinList.slice();
    var removed = was.filter(function (p) {
      return p.item === id && inView(p);
    });
    setState({
      pinList: was.filter(function (p) {
        return removed.indexOf(p) < 0;
      }),
    });
    savePins();
    if (pinFor() !== null) {
      toast(t("toast.unpinned", { s: id }));
      return;
    }
    toastAction(
      t("toast.unpinnedAll", { s: id }),
      t("toast.undo"),
      function () {
        var list = state.pinList.slice();
        removed.forEach(function (p) {
          var there = list.some(function (q) {
            return q.item === p.item && q.project === p.project;
          });
          if (!there) list.splice(Math.min(was.indexOf(p), list.length), 0, p);
        });
        setState({ pinList: pinTuples(list) });
        savePins();
      },
    );
  }
  function ids(list) {
    return (Array.isArray(list) ? list : []).filter(function (x, i, all) {
      return typeof x === "string" && all.indexOf(x) === i;
    });
  }
  function setNavPrefs(prefs) {
    var patch = {};
    if (prefs && prefs.hidden !== undefined) patch.hidden = ids(prefs.hidden);
    if (prefs && prefs.order !== undefined) patch.order = ids(prefs.order);
    setState(patch);
    return saveShell(patch);
  }
  function setPins(list) {
    setState({ pinList: pinsForView(ids(list)) });
    return savePins();
  }
  function setCollapsed(on) {
    setState({ collapsed: !!on });
    return saveShell({ collapsed: state.collapsed });
  }
  function setDock(on) {
    dockOpen = !!on;
    renderDock();
    return rememberDock();
  }
  function orderedNav() {
    var rank = function (id) {
      var i = state.order.indexOf(id);
      return i < 0 ? Infinity : i;
    };
    var gs = GROUPS.slice().sort(byOrder);
    var out = [];
    gs.forEach(function (g) {
      NAV.filter(function (n) {
        return n.group === g.id && state.features[n.feature] !== false;
      })
        .sort(function (a, b) {
          return rank(a.id) - rank(b.id) || byOrder(a, b);
        })
        .forEach(function (n) {
          out.push(n);
        });
    });
    return out;
  }
  var toastTimer = null;
  function clearOfMarked(el, again) {
    if (!el || !el.getBoundingClientRect || !document.querySelectorAll) return;
    if (!again) {
      var look = function () {
        if (!el.isConnected) return;
        clearOfMarked(el, true);
        setTimeout(look, 250);
      };
      setTimeout(look, 120);
    }
    var marks = document.querySelectorAll("[data-toast-clear]");
    for (var pass = 0; pass < 4; pass++) {
      var r = el.getBoundingClientRect();
      var moved = false;
      for (var i = 0; i < marks.length; i++) {
        var m = marks[i].getBoundingClientRect();
        if (!m.width || !m.height) continue;
        var hit =
          r.left < m.right &&
          r.right > m.left &&
          r.top < m.bottom &&
          r.bottom > m.top;
        if (hit) {
          el.style.bottom = Math.ceil(window.innerHeight - m.top + 8) + "px";
          moved = true;
        }
      }
      if (!moved) return;
    }
  }
  function toast(msg) {
    if (!document.body || !document.createElement) return;
    var old = document.querySelector && document.querySelector(".den-toast");
    if (old && old.remove) old.remove();
    var el = document.createElement("div");
    el.className = "den-toast";
    if (el.setAttribute) el.setAttribute("role", "status");
    el.textContent = msg;
    if (document.body.appendChild) document.body.appendChild(el);
    clearOfMarked(el);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      if (el.remove) el.remove();
    }, 2200);
  }
  function toastAction(msg, label, onAction, ms, link) {
    if (!document.body || !document.createElement) return null;
    var old = document.querySelector && document.querySelector(".den-toast");
    if (old && old.remove) old.remove();
    var el = document.createElement("div");
    el.className = "den-toast den-toast-act";
    el.setAttribute("role", "status");
    el.setAttribute("data-toast", "action");
    var text = document.createElement("span");
    text.className = "den-tmsg";
    text.setAttribute("data-toast-msg", "");
    text.textContent = msg;
    var b = document.createElement("button");
    b.type = "button";
    b.className = "den-tbtn";
    b.setAttribute("data-toast-btn", "");
    b.textContent = label;
    var done = false;
    b.addEventListener("click", function () {
      if (done) return;
      done = true;
      clearTimeout(toastTimer);
      el.remove();
      onAction();
    });
    var acts = document.createElement("span");
    acts.className = "den-tacts";
    acts.appendChild(b);
    if (link && link.href) {
      var a = document.createElement("a");
      a.className = "den-tlink";
      a.href = link.href;
      a.textContent = link.label;
      acts.appendChild(a);
    }
    el.appendChild(text);
    el.appendChild(acts);
    document.body.appendChild(el);
    clearOfMarked(el);
    var left = ms || 10000;
    var since = Date.now();
    var held = 0;
    var go = function () {
      clearTimeout(toastTimer);
      since = Date.now();
      toastTimer = setTimeout(function () {
        done = true;
        if (el.remove) el.remove();
      }, left);
    };
    var hold = function () {
      if (held++ === 0) {
        clearTimeout(toastTimer);
        left = Math.max(1000, left - (Date.now() - since));
      }
    };
    var letGo = function () {
      if (held > 0 && --held === 0 && !done) go();
    };
    if (el.addEventListener) {
      el.addEventListener("mouseenter", hold);
      el.addEventListener("mouseleave", letGo);
      el.addEventListener("focusin", hold);
      el.addEventListener("focusout", letGo);
    }
    go();
    return el;
  }

  var topOpen = [];
  var TOP_MARGIN = 8;
  function topSupported(el) {
    return typeof el.showPopover === "function";
  }
  function topPlace(el, anchor, opts) {
    topPlaceAt(el, anchor, opts);
    if (opts.sheet) return;
    try {
      if (el.matches(":popover-open")) return;
    } catch (e) {
      /* empty */
    }
    var want = {
      top: parseFloat(el.style.getPropertyValue("top")),
      left: parseFloat(el.style.getPropertyValue("left")),
    };
    if (isNaN(want.top) || isNaN(want.left)) return;
    var got = el.getBoundingClientRect();
    var dy = got.top - want.top;
    var dx = got.left - want.left;
    if (Math.abs(dy) < 0.5 && Math.abs(dx) < 0.5) return;
    el.style.setProperty("top", want.top - dy + "px", "important");
    el.style.setProperty("left", want.left - dx + "px", "important");
  }
  function topPlaceAt(el, anchor, opts) {
    var r = anchor.getBoundingClientRect();
    var gap = opts.gap != null ? opts.gap : 4;
    el.style.maxHeight = "";
    if (opts.sheet) {
      el.style.removeProperty("top");
      el.style.removeProperty("left");
      return;
    }
    if (opts.side === "right") {
      var row = typeof opts.row === "function" ? opts.row() : null;
      var rr = row ? row.getBoundingClientRect() : r;
      var bw = el.offsetWidth;
      var bh = el.offsetHeight;
      var bl = Math.min(r.right + gap, window.innerWidth - bw - TOP_MARGIN);
      var bt = Math.min(
        rr.top + (opts.dy || 0),
        window.innerHeight - bh - TOP_MARGIN,
      );
      el.style.setProperty("top", Math.max(TOP_MARGIN, bt) + "px", "important");
      el.style.setProperty(
        "left",
        Math.max(TOP_MARGIN, bl) + "px",
        "important",
      );
      return;
    }
    var w = el.offsetWidth;
    var h = el.offsetHeight;
    var vw = window.innerWidth;
    var below = window.innerHeight - r.bottom - gap - TOP_MARGIN;
    var above = r.top - gap - TOP_MARGIN;
    var up = h > below && above > below;
    var room = Math.max(80, up ? above : below);
    if (h > room) {
      el.style.maxHeight = room + "px";
      h = room;
    }
    var top = up ? r.top - gap - h : r.bottom + gap;
    var left = opts.align === "right" ? r.right - w : r.left;
    left = Math.max(TOP_MARGIN, Math.min(left, vw - w - TOP_MARGIN));
    el.style.setProperty("top", Math.max(TOP_MARGIN, top) + "px", "important");
    el.style.setProperty("left", left + "px", "important");
  }
  function topIndex(el) {
    for (var i = 0; i < topOpen.length; i++) if (topOpen[i].el === el) return i;
    return -1;
  }
  function topShow(el, anchor, opts) {
    if (!el || !anchor) return;
    opts = opts || {};
    var i = topIndex(el);
    if (i >= 0) {
      topOpen[i].anchor = anchor;
      topOpen[i].opts = opts;
    } else {
      if (topSupported(el)) {
        if (!el.hasAttribute("popover")) {
          el.setAttribute("popover", "manual");
          el.setAttribute("data-den-top-added", "");
        }
        try {
          if (!el.matches(":popover-open")) el.showPopover();
        } catch (e) {
          /* empty */
        }
      }
      var o = { el: el, anchor: anchor, opts: opts, mo: null };
      if (typeof MutationObserver === "function") {
        o.mo = new MutationObserver(function () {
          topCheck(o);
        });
        o.mo.observe(el, {
          attributes: true,
          attributeFilter: ["style", "class", "hidden"],
        });
      }
      topOpen.push(o);
    }
    el.classList.add("den-toplayer");
    topPlace(el, anchor, opts);
  }
  function topHide(el) {
    var i = topIndex(el);
    if (i < 0) return;
    var o = topOpen.splice(i, 1)[0];
    if (o.mo) o.mo.disconnect();
    try {
      if (el.matches && el.matches(":popover-open")) el.hidePopover();
    } catch (e) {
      /* empty */
    }
    if (el.hasAttribute("data-den-top-added")) {
      el.removeAttribute("popover");
      el.removeAttribute("data-den-top-added");
    }
    el.classList.remove("den-toplayer");
    el.style.removeProperty("top");
    el.style.removeProperty("left");
  }
  function topCheck(o) {
    if (
      !o.el.isConnected ||
      !o.anchor.isConnected ||
      o.el.hidden ||
      getComputedStyle(o.el).display === "none"
    )
      topHide(o.el);
  }
  function topReplace() {
    topOpen.slice().forEach(function (o) {
      topCheck(o);
      if (topIndex(o.el) >= 0) topPlace(o.el, o.anchor, o.opts);
    });
  }
  window.addEventListener("resize", topReplace);
  document.addEventListener("scroll", topReplace, true);

  var openPop = null;
  function closeMenu(refocus) {
    if (!openPop) return;
    var o = openPop;
    openPop = null;
    topHide(o.el);
    if (o.el.remove) o.el.remove();
    o.anchor.setAttribute("aria-expanded", "false");
    o.anchor.removeAttribute("aria-controls");
    if (refocus && o.anchor.focus) o.anchor.focus();
  }
  function menuRows(pop) {
    return Array.prototype.slice
      .call(pop.querySelectorAll(".den-mi"))
      .filter(function (r) {
        return !r.hidden;
      });
  }
  function openMenu(anchor, menu) {
    var again = openPop && openPop.anchor === anchor;
    closeMenu(false);
    if (again || !menu) return;
    var pop = document.createElement("div");
    pop.className = "den-pop";
    pop.tabIndex = -1;
    pop.id = "den-pop-" + (anchor.dataset.scope || "menu");
    pop.setAttribute("role", "menu");
    pop.setAttribute("aria-label", menu.label);
    var html = "";
    var acts = [];
    (menu.items || []).forEach(function (it) {
      if (it.heading != null)
        html +=
          '<div class="den-ml" aria-hidden="true">' +
          esc(it.heading) +
          "</div>";
      else if (it.hr) html += '<div class="den-hr" role="separator"></div>';
      else if (it.note != null)
        html += '<p class="den-mnote' + (it.org ? ' den-menu-org" data-den-menu-org' : '"') + ' role="status">' + esc(it.note) + "</p>";
      else if (it.slot != null)
        html +=
          '<div class="den-mslot" data-slot="' +
          esc(it.slot) +
          '"' +
          (it.hidden ? " hidden" : "") +
          "></div>";
      else {
        var radio = it.checked != null;
        var tag = it.href ? "a" : "button";
        html +=
          "<" +
          tag +
          ' class="den-mi" tabindex="-1" data-i="' +
          acts.length +
          '" role="' +
          (radio ? "menuitemradio" : "menuitem") +
          '"' +
          (radio
            ? ' aria-checked="' + (it.checked ? "true" : "false") + '"'
            : "") +
          (it.href ? ' href="' + esc(it.href) + '"' : ' type="button"') +
          (it.title ? ' title="' + esc(it.title) + '"' : "") +
          (it.key ? ' data-menu-key="' + esc(it.key) + '"' : "") +
          (it.tag
            ? ' aria-label="' + esc(it.label + ", " + it.tag) + '"'
            : "") +
          '><span class="den-mi-l">' +
          esc(it.label) +
          "</span>" +
          (it.tag
            ? '<span class="den-mtag" aria-hidden="true">' +
              esc(it.tag) +
              "</span>"
            : "") +
          "</" +
          tag +
          ">";
        acts.push(it);
      }
    });
    pop.innerHTML = html;
    var filterField =
      anchor.dataset && anchor.dataset.scope
        ? DUI.attachMenuFilter(pop, {
            label: menu.label,
            lang: lang,
            onClose: function (refocus) {
              closeMenu(refocus);
            },
          })
        : null;
    var host =
      (anchor.closest && anchor.closest("dialog[open]")) || document.body;
    host.appendChild(pop);
    openPop = { el: pop, anchor: anchor };
    anchor.setAttribute("aria-expanded", "true");
    anchor.setAttribute("aria-controls", pop.id);
    topShow(pop, anchor, { gap: 6 });
    pop.addEventListener("click", function (e) {
      var row = e.target.closest ? e.target.closest(".den-mi") : null;
      if (!row) return;
      var it = acts[+row.getAttribute("data-i")];
      if (!it.href) e.preventDefault();
      closeMenu(true);
      if (it.onSelect) it.onSelect(it);
    });
    pop.addEventListener("keydown", function (e) {
      var rows = menuRows(pop);
      var i = rows.indexOf(document.activeElement);
      var next =
        e.key === "ArrowDown"
          ? (i + 1) % rows.length
          : e.key === "ArrowUp"
            ? (i - 1 + rows.length) % rows.length
            : e.key === "Home"
              ? 0
              : e.key === "End"
                ? rows.length - 1
                : -1;
      if (next >= 0 && rows.length) {
        e.preventDefault();
        rows[next].focus();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeMenu(true);
      } else if (e.key === "Tab") closeMenu(true);
      else if (e.key === " " && rows[i] && rows[i].tagName === "A") {
        e.preventDefault();
        rows[i].click();
      }
    });
    var rows = menuRows(pop);
    var first = pop.querySelector('.den-mi[aria-checked="true"]') || rows[0];
    if (filterField) filterField.focus();
    else if (first) first.focus();
    else pop.focus();
  }
  document.addEventListener("mousedown", function (e) {
    if (!openPop) return;
    var tg = e.target;
    if (openPop.el.contains(tg) || openPop.anchor.contains(tg)) return;
    closeMenu(false);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && openPop) closeMenu(true);
  });
  window.addEventListener("resize", function () {
    closeMenu(false);
  });

  function navHref(id) {
    for (var i = 0; i < NAV.length; i++)
      if (NAV[i].id === id) return NAV[i].href;
    return "/";
  }
  function orgCrumb(word, value, menu, hidden) {
    return {
      id: "org-crumb",
      key: "org",
      label: word,
      value: value,
      menu: menu ? true : null,
      hidden: !!hidden,
      cls: "den-org",
      optional: true,
      valueCls: "den-org-name",
    };
  }

  [
    { id: "develop", label: "g.develop", order: 10 },
    { id: "verify", label: "g.verify", order: 20 },
    { id: "ship", label: "g.ship", order: 30 },
  ].forEach(function (g) {
    GROUPS.push({ id: g.id, label: g.label, order: g.order, from: null });
  });
  [
    {
      id: "local-dev",
      label: "n.workspaces",
      icon: "overview",
      group: "develop",
      order: 10,
      href: "/local-dev",
      keywords: ["Local Dev", "workspaces"],
    },
    {
      id: "graph",
      label: "n.graph",
      icon: "graph",
      group: "develop",
      order: 15,
      href: "/graph",
    },
    {
      id: "agents",
      label: "n.agents",
      icon: "agents",
      group: "develop",
      order: 17,
      href: "/agents",
      keywords: ["sessions", "terminal"],
      badge: function (s) {
        if (s.agentsNeedYou > 0)
          return { n: s.agentsNeedYou, what: "waiting", warn: true };
        return s.helpersRunning > 0
          ? { n: s.helpersRunning, what: "running" }
          : null;
      },
    },
    { id: "server-agent", label: "n.denAgent", icon: "assistant", group: "develop", order: 17.1, href: "/server-agent", keywords: ["agent", "update", "onboarding"] },
    { id: "coach", label: "n.coach", icon: "coach", group: "develop", order: 17.2, href: "/server-agent?tab=coach", keywords: ["coach", "improve", "findings"], badge: function (s) { return s.coachNew > 0 ? { n: s.coachNew, ok: true } : null; } },
    {
      id: "terminal",
      label: "n.terminal",
      tip: "n.terminalTip",
      icon: "terminal",
      group: "develop",
      order: 17.5,
      href: "/terminals",
      keywords: ["terminal", "shell", "console", "command line"],
    },
    {
      id: "services",
      label: "n.services",
      icon: "services",
      group: "develop",
      order: 20,
      href: "/services",
      badge: function (s) {
        return s.down > 0 ? { n: s.down, bad: true, what: "down" } : null;
      },
    },
    {
      id: "logs",
      label: "n.logs",
      icon: "logs",
      group: "develop",
      order: 30,
      href: "/logs",
      badge: function (s) {
        return s.openLogs > 0 ? { n: s.openLogs, what: "open" } : null;
      },
    },
    {
      id: "verify",
      label: "n.verify",
      icon: "tests",
      group: "verify",
      order: 10,
      href: "/verify",
      feature: "verify",
    },
    {
      id: "tests",
      label: "n.tests",
      icon: "tests",
      group: "verify",
      order: 20,
      href: "/test-runs",
      feature: "verify",
    },
    {
      id: "environments",
      label: "n.environments",
      icon: "envs",
      group: "ship",
      order: 10,
      href: "/environments",
    },
    {
      id: "release",
      label: "n.releases",
      icon: "releases",
      group: "ship",
      order: 20,
      href: "/release",
      feature: "releases",
    },
    {
      id: "edge",
      label: "n.edge",
      icon: "edge",
      group: "ship",
      order: 30,
      href: "/edge",
      when: function (s) {
        return s.edge === true;
      },
    },
  ].forEach(function (n) {
    NAV.push({
      id: n.id,
      label: n.label,
      tip: n.tip || "",
      icon: n.icon,
      group: n.group,
      order: n.order,
      href: n.href,
      badge: n.badge || null,
      when: n.when || null,
      feature: n.feature,
      keywords: n.keywords || [],
      from: null,
    });
  });
  var SETTINGS = {
    id: "settings",
    label: "n.settings",
    icon: "settings",
    href: "?settings=general",
  };

  var slotStart =
    DUI.scopeHtml({
      label: t("scope"),
      crumbs: [
        orgCrumb(t("k.org"), "", false, true),
        {
          id: "ws-pill",
          key: "ws",
          label: t("k.ws"),
          value: "",
          menu: true,
          hidden: true,
        },
        {
          id: "env-btn",
          key: "env",
          label: t("k.env"),
          value: "local",
          menu: true,
        },
      ],
      after:
        '<select id="env-sel" hidden aria-hidden="true" tabindex="-1"><option value="local">local</option></select>',
    }) + DUI.searchHtml({ lang: lang });
  var slotEnd =
    '<button type="button" class="den-chip" id="den-status" aria-haspopup="dialog" aria-expanded="false" aria-busy="true">' +
    '<span class="den-dot off" aria-hidden="true"></span><span class="den-n">' +
    esc(t("status.checking")) +
    "</span></button>" +
    '<button type="button" class="den-chip" id="den-runs">' +
    '<span class="den-dot off" aria-hidden="true"></span><span class="den-n den-lbl-l">' +
    esc(t("runs.title")) +
    "</span></button>" +
    '<button type="button" class="den-chip" id="den-lock" aria-haspopup="dialog" aria-expanded="false" hidden>' +
    '<span class="den-lock-ic" aria-hidden="true">🔑</span><span class="den-lbl-l">' +
    esc(t("lock.waiting")) +
    "</span></button>";
  var slotBell = DUI.bellButtonHtml({ label: t("bell.title") });
  host.className = "den-shell";
  host.innerHTML = DUI.shellHtml({
    product: { name: "__DEN_CLI__", title: "__DEN_TITLE__" },
    lang: lang,
    report: !state.reportOff,
    slots: {
      start: slotStart,
      end: slotEnd,
      bell: slotBell,
      account:
        '<span class="den-user" id="den-user">' +
        DUI.appearanceButtonHtml({
          label: t("um.label"),
          title: t("um.title"),
        }) +
        "</span>",
    },
  });
  var nav = host.querySelector(".den-rail");
  nav.innerHTML = ""; host.querySelector(".den-top").setAttribute("data-org-in-menu", "");

  var scopeMenus = {
    org: null,
    ws: null,
    env: function () {
      var sel = document.getElementById("env-sel");
      if (!sel) return null;
      var items = [{ heading: t("k.env") }];
      Array.prototype.forEach.call(sel.options, function (o) {
        items.push({
          label: o.textContent,
          checked: o.value === sel.value,
          onSelect: function () {
            if (sel.value === o.value) return;
            sel.value = o.value;
            syncEnv();
            sel.dispatchEvent(new Event("change", { bubbles: true }));
          },
        });
      });
      return { label: t("k.env"), items: items };
    },
  };
  function scopeMenu(kind) {
    var m = scopeMenus[kind];
    return DUI.withOrgMenu(kind, typeof m === "function" ? m() : m, host, scopeMenus.org, t(orgWord));
  }
  DUI.hydrateScope(host, {
    onOpen: function (key, b) {
      openMenu(b, scopeMenu(key));
    },
  });
  host.addEventListener("keydown", function (e) {
    var b = e.target.closest ? e.target.closest("[data-scope]") : null;
    if (!b || b.tagName !== "BUTTON") return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!openPop || openPop.anchor !== b)
        openMenu(b, scopeMenu(b.dataset.scope));
      if (e.key === "ArrowUp" && openPop) {
        var rows = menuRows(openPop.el);
        if (rows.length) rows[rows.length - 1].focus();
      }
    }
  });
  function setValue(btn, value, title) {
    if (!btn) return;
    btn.querySelector(".den-vn").textContent = value;
    if (title != null) btn.title = title;
  }
  function syncEnv() {
    var sel = document.getElementById("env-sel");
    if (sel) setValue(document.getElementById("env-btn"), sel.value);
  }
  var envSel = document.getElementById("env-sel");
  if (envSel) envSel.addEventListener("change", syncEnv);

  var orgWord = "k.org";
  function paintOrgWord(el) {
    var k = el && el.querySelector && el.querySelector(".den-k");
    if (k) k.textContent = t(orgWord);
  }
  function setOrg(org) {
    var el = document.getElementById("org-crumb");
    if (!el || !org || !org.title) return false;
    if (el.tagName === "BUTTON") {
      var tmp = document.createElement("span");
      tmp.innerHTML = DUI.scopeCrumbHtml(orgCrumb(t(orgWord), "", false));
      var span = tmp.firstChild;
      el.replaceWith(span);
      el = span;
    }
    scopeMenus.org = null;
    paintOrgWord(el);
    el.querySelector(".den-org-name").textContent = org.title;
    el.title = t(org.id ? "org.titleId" : "org.title", {
      title: org.title,
      id: org.id,
    });
    el.hidden = false;
    var sep = el.nextElementSibling;
    if (sep && sep.classList.contains("den-org-sep")) sep.hidden = false;
    return true;
  }
  function setOrgs(orgs, current, onSelect) {
    var list = (Array.isArray(orgs) ? orgs : []).filter(function (o) {
      return o && o.id;
    });
    orgWord =
      list.length &&
      list.every(function (o) {
        return o.configured === false;
      })
        ? "k.repoOwner"
        : "k.org";
    var cur = null;
    for (var i = 0; i < list.length; i++)
      if (list[i].id === current) cur = list[i];
    cur = cur || list[0];
    var title = function (o) {
      return o.title || o.label || o.id;
    };
    if (list.length < 2)
      return cur ? setOrg({ id: cur.id, title: title(cur) }) : false;
    var el = document.getElementById("org-crumb");
    if (!el) return false;
    if (el.tagName !== "BUTTON") {
      var tmp = document.createElement("span");
      tmp.innerHTML = DUI.scopeCrumbHtml(orgCrumb(t(orgWord), "", true));
      var btn = tmp.firstChild;
      el.replaceWith(btn);
      el = btn;
    }
    el.hidden = false;
    paintOrgWord(el);
    setValue(
      el,
      title(cur),
      t("org.titleId", { title: title(cur), id: cur.id }),
    );
    var sep = el.nextElementSibling;
    if (sep && sep.classList.contains("den-org-sep")) sep.hidden = false;
    scopeMenus.org = {
      label: t(orgWord),
      items: [{ heading: t(orgWord) }].concat(
        list.map(function (o) {
          return {
            label: title(o),
            checked: o.id === cur.id,
            tag:
              typeof o.workspaces === "number"
                ? t("org.n", { n: o.workspaces })
                : null,
            onSelect: function () {
              if (o.id === cur.id) return;
              setOrgs(list, o.id, onSelect);
              if (typeof onSelect === "function") onSelect(o.id);
              try {
                window.dispatchEvent(
                  new CustomEvent("den:org", { detail: { id: o.id } }),
                );
              } catch (e) {
                /* empty */
              }
            },
          };
        }),
      ),
    };
    return true;
  }
  var workspaceNameList = [];
  function workspaceNames() {
    return workspaceNameList.slice();
  }
  function paintProjectColour(btn, colour) {
    var vn = btn.querySelector(".den-vn");
    var dot = btn.querySelector(".den-pc");
    if (!colour || !vn) {
      if (dot) dot.parentNode.removeChild(dot);
      return;
    }
    if (!dot) {
      dot = document.createElement("span");
      dot.className = "den-pc";
      dot.setAttribute("aria-hidden", "true");
      vn.parentNode.insertBefore(dot, vn);
    }
    dot.setAttribute("data-pc", colour);
  }
  var projectColourMap = {};
  function setWorkspaces(model) {
    var coloursWere = JSON.stringify(projectColourMap);
    projectColourMap =
      model && model.colours && typeof model.colours === "object"
        ? model.colours
        : {};
    if (JSON.stringify(projectColourMap) !== coloursWere)
      try {
        window.dispatchEvent(new CustomEvent("den:project-colours-shown"));
      } catch (e) {
        /* empty */
      }
    workspaceNameList =
      model && Array.isArray(model.names) ? model.names.slice() : [];
    var pinProject =
      model && typeof model.pinProject === "string" ? model.pinProject : null;
    var pinImplicit = !!(model && model.pinImplicit === true && pinProject);
    var first = model && !state.pinViewKnown;
    if (
      first ||
      pinProject !== state.pinProject ||
      pinImplicit !== state.pinImplicit
    )
      setState({
        pinProject: pinProject,
        pinImplicit: pinImplicit,
        pinViewKnown: !!model || state.pinViewKnown,
      });
    if (first) placePins();
    var btn = document.getElementById("ws-pill");
    if (!btn) return;
    var sep = btn.nextElementSibling;
    if (!model) {
      btn.hidden = true;
      if (sep) sep.hidden = true;
      scopeMenus.ws = null;
      return;
    }
    btn.toggleAttribute("data-empty", !!model.empty);
    setValue(btn, model.label, model.title || null);
    paintProjectColour(btn, model.colour);
    DUI.setCrumbTag(btn, model.isDefault ? t("ws.defaultTag") : "");
    btn.hidden = false;
    if (sep) sep.hidden = false;
    var items = [{ heading: t("k.ws") }];
    if (!model.items || !model.items.length)
      items.push({ label: t("ws.none"), href: navHref("local-dev") });
    (model.items || []).forEach(function (it) {
      items.push({
        label: it.label,
        checked: !!it.checked,
        title: it.title || null,
        onSelect: function () {
          if (typeof model.onSelect !== "function") return;
          if (it.checked && (it.value === "all" || it.value === model.focus))
            return;
          model.onSelect(it.value, model.focus || null, !!it.checked);
        },
      });
    });
    items.push({ hr: true });
    items.push({ label: t("ws.manage"), href: navHref("local-dev") });
    scopeMenus.ws = { label: t("k.ws"), items: items };
  }

  function healthDot(id) {
    var s = state.health[id];
    var cls =
      s === "down"
        ? " bad"
        : s === "degraded"
          ? " warn"
          : s === "ok"
            ? ""
            : " off";
    return '<span class="den-dot' + cls + '" aria-hidden="true"></span>';
  }
  function pinVisit(id) {
    var url = state.pinUrls && state.pinUrls[id];
    if (!url) return "";
    var off = state.pinOff || {};
    var down = Object.prototype.hasOwnProperty.call(off, id)
      ? !!off[id]
      : state.health[id] === "down";
    var live = !down && /^https?:\/\//i.test(url);
    return (
      '<a class="den-pvisit" tabindex="-1" data-visit="' +
      esc(id) +
      '" data-url="' +
      esc(url) +
      '"' +
      (live
        ? ' href="' + esc(url) + '" target="_blank" rel="noopener noreferrer"'
        : ' role="link" aria-disabled="true"') +
      ' aria-label="' +
      esc(t("act.visitX", { s: id })) +
      '" title="' +
      esc(down ? t("svp.notRunning") : url) +
      '"><span aria-hidden="true">↗</span></a>'
    );
  }
  function visitPin(b) {
    if (b.getAttribute("aria-disabled") === "true" || !b.hasAttribute("href")) {
      toast(t("svp.notRunning"));
      return false;
    }
    return true;
  }
  var servicePanel = null;
  function setServicePanel(p) {
    servicePanel = p && typeof p.open === "function" ? p : null;
  }
  function pinHref(id) {
    var repo = id.split("/")[0];
    return "/services#repo-" + encodeURIComponent(repo);
  }
  function terminalHref() {
    var ws = "";
    try {
      var q = new URLSearchParams(location.search);
      ws = q.get("project") || q.get("ws") || "";
    } catch (_) {
      ws = "";
    }
    return (
      "/terminals?terminal=1" + (ws ? "&project=" + encodeURIComponent(ws) : "")
    );
  }
  function railModel() {
    var groups = [];
    var entries = [];
    var shown = state.pins;
    if (shown.length) {
      groups.push({ id: "pinned", label: t("g.pinned") });
      shown.forEach(function (p) {
        entries.push({
          id: "pin-" + p,
          group: "pinned",
          href: pinHref(p),
          label: p,
          lead: healthDot(p),
          mono: true,
          pin: p,
          kind: "service",
          after: pinVisit(p),
          attrs: {
            "data-pin": p,
            "data-svpanel": p,
            "aria-haspopup": "dialog",
            "aria-expanded": state.svpOpen === p ? "true" : "false",
          },
        });
      });
    }
    var ordered = orderedNav();
    GROUPS.slice()
      .sort(byOrder)
      .forEach(function (g) {
        var items = ordered.filter(function (n) {
          return (
            n.group === g.id &&
            state.hidden.indexOf(n.id) < 0 &&
            (!n.when || n.when(state))
          );
        });
        if (!items.length) return;
        groups.push({ id: g.id, label: t(g.label), from: g.from });
        items.forEach(function (n) {
          var b = n.badge ? n.badge(state) : null;
          entries.push({
            id: n.id,
            group: g.id,
            href: n.href,
            label: t(n.label),
            icon: n.icon,
            tip: n.tip ? t(n.tip) : "",
            current: n.id === railLit,
            badge: b,
          });
        });
      });
    var foot = [];
    var hub = hubEntry();
    if (hub) foot.push(hub);
    return {
      nav: entries,
      groups: groups,
      foot: foot,
      settings: {
        href: SETTINGS.href,
        label: t(SETTINGS.label),
        current: page === SETTINGS.id,
      },
      account: accountModel(),
      lang: lang,
      collapsed: state.collapsed,
      folded: state.folded,
    };
  }

  function hubTarget(u) {
    try {
      var x = new URL(u);
      return x.protocol === "https:" ||
        (x.protocol === "http:" &&
          (x.hostname === "localhost" ||
            x.hostname === "127.0.0.1" ||
            /\.localhost$/.test(x.hostname)))
        ? x.href
        : "";
    } catch (e) {
      return "";
    }
  }
  function hubLink() {
    var h = state.hub;
    if (!h || !h.configured) return null;
    var href =
      h.state === "connected"
        ? hubTarget(h.teamUrl || "") || hubTarget(h.url || "")
        : "";
    if (href) return { href: href, team: h.team || "" };
    var key =
      {
        rejected: "hub.railRejected",
        forbidden: "hub.railForbidden",
        no_token: "hub.railNoToken",
        unreachable: "hub.railUnreachable",
        bad_config: "hub.railBadConfig",
      }[h.state] ||
      (h.state === "connected" ? "hub.railBadUrl" : "hub.railUnreachable");
    var off =
      {
        rejected: "reconnect",
        forbidden: "forbidden",
        no_token: "connect",
        unreachable: "unreachable",
        bad_config: "config",
      }[h.state] || (h.state === "connected" ? "config" : "unreachable");
    return { href: "", why: t(key), off: off };
  }
  function hubEntry() {
    var h = state.hub;
    var link = hubLink();
    if (!link) return null;
    var label = h.team || t("hub.rail");
    if (!link.href)
      return {
        id: "hub",
        cls: "den-hub",
        href: "/?settings=agents.hub",
        label: label,
        icon: "hub",
        kind: "hub",
        off: link.off,
        attrs: { "data-hub": h.state || "unknown" },
      };
    var n = typeof h.unread === "number" && h.unread > 0 ? h.unread : 0;
    return {
      id: "hub",
      cls: "den-hub",
      href: link.href,
      label: label,
      icon: "hub",
      kind: "hub",
      badge: n ? { n: n > 99 ? "99+" : n, what: "waiting" } : null,
      attrs: { "data-hub": "connected" },
    };
  }

  function accountModel() {
    var id = state.identity;
    if (!id) return null;
    var gh =
      id.kind === "github" && id.login
        ? id
        : id.kind === "local" && id.owner && id.owner.login
          ? id.owner
          : null;
    var h = state.hub;
    var hubName =
      gh &&
      id.via !== "fixture" &&
      h &&
      h.state === "connected" &&
      typeof h.name === "string" &&
      h.name &&
      typeof h.login === "string" &&
      h.login.toLowerCase() === String(gh.login).toLowerCase()
        ? h.name
        : undefined;
    var realName = function (n) {
      return n && !DUI.sameAsLogin(n, gh.login) ? n : undefined;
    };
    var who = gh
      ? {
          login: gh.login,
          name: realName(gh.name) || realName(hubName),
          role:
            gh.role === "owner" ? t("acct.roleOwner") : gh.role || undefined,
        }
      : { local: true, lang: lang };
    return Object.assign(who, {
      navId: "identity",
      href: "/?account=profile",
      id: "den-ident",
      attrs: { "data-ident": id.kind },
    });
  }
  function applyIdentity(b) {
    if (!b || !b.identity) return;
    var was = state.identity;
    if (!was || was.kind !== b.identity.kind || was.login !== b.identity.login)
      setState({ identity: b.identity });
    if (b.justSignedIn)
      toast(
        t("ident.toast", {
          name: b.product || "__DEN_TITLE__",
          host: b.machine || "",
        }),
      );
  }

  var shellUi = DUI.hydrateShell(host, {
    lang: lang,
    onCollapse: function (next) {
      setState({ collapsed: next });
      saveShell({ collapsed: state.collapsed });
    },
    onUnpin: function (id) {
      unpin(id);
    },
    folds: {
      get: function () {
        return state.folded;
      },
      set: function (ids) {
        state.folded = ids;
        saveShell({ folded: ids });
      },
    },
    inert: function () {
      return [
        host.querySelector(".den-top"),
        document.getElementById("den-content"),
        document.getElementById("den-dock"),
      ];
    },
    menuOpen: function () {
      return !!openPop;
    },
  });
  function renderRail(force) {
    if (!nav || !shellUi) return;
    shellUi.paint(DUI.railHtml(railModel()), force);
  }
  nav.addEventListener("click", function (e) {
    var tgt = e.target;
    var term = tgt && tgt.closest ? tgt.closest('[data-nav="terminal"]') : null;
    if (term) term.setAttribute("href", terminalHref());
    var v = tgt && tgt.closest ? tgt.closest("[data-visit]") : null;
    if (v) {
      if (!visitPin(v)) e.preventDefault();
      return;
    }
    var sp = tgt && tgt.closest ? tgt.closest("[data-svpanel]") : null;
    if (
      sp &&
      servicePanel &&
      e.button === 0 &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.shiftKey &&
      !e.altKey
    ) {
      e.preventDefault();
      servicePanel.open(sp.getAttribute("data-svpanel"), sp, {
        fromRail: true,
      });
    }
  });

  function applyState() {
    document.documentElement.classList.toggle(
      "den-report-off",
      !!state.reportOff,
    );
    if (shellUi) shellUi.setCollapsed(!!state.collapsed);
    else if (document.body && document.body.classList)
      document.body.classList.toggle("den-rail-collapsed", !!state.collapsed);
  }

  document.addEventListener(
    "keydown",
    function (e) {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.shiftKey &&
        !e.altKey &&
        (e.key === "F" || e.key === "f" || e.code === "KeyF") &&
        !state.reportOff
      ) {
        e.preventDefault();
        openReport();
      }
    },
    true,
  );
  var chip = document.getElementById("version-pill");
  if (chip)
    chip.addEventListener("click", function () {
      if (typeof window.openChangelog === "function") window.openChangelog();
    });

  var ph = null;
  function scopeText() {
    var parts = [];
    var org = document.getElementById("org-crumb");
    if (org && !org.hidden) {
      var on =
        org.querySelector(".den-org-name") || org.querySelector(".den-vn");
      if (on && on.textContent) parts.push(on.textContent);
    }
    var over = (ph && ph.over) || {};
    [
      ["ws-pill", over.ws],
      ["env-btn", over.env],
    ].forEach(function (p) {
      if (p[1]) return parts.push(p[1]);
      var b = document.getElementById(p[0]);
      var v = b && !b.hidden && !("empty" in b.dataset) ? b.querySelector(".den-vn") : null;
      if (v && v.textContent) parts.push(v.textContent);
    });
    return parts.join(" / ");
  }
  function paintPageSub() {
    if (!ph || ph.subFixed) return;
    var text = scopeText();
    if (ph.sub.textContent !== text) ph.sub.textContent = text;
  }
  function ensurePageHeader() {
    var main = document.getElementById("den-content");
    if (!main || main.querySelector("h1")) return;
    var label = "";
    NAV.forEach(function (n) {
      if (n.id === page) label = t(n.label);
    });
    if (!label) {
      var title = String(document.title || "");
      label = title.indexOf(" · ") >= 0 ? title.split(" · ").pop() : "";
    }
    if (!label) return;
    var el = document.createElement("div");
    el.className = "ph den-ph";
    el.innerHTML =
      '<div class="den-ph-h"><h1></h1><div class="sub"></div></div>' +
      '<div class="act" hidden></div>';
    el.querySelector("h1").textContent = label;
    main.insertBefore(el, main.firstChild);
    ph = {
      el: el,
      h1: el.querySelector("h1"),
      sub: el.querySelector(".sub"),
      act: el.querySelector(".act"),
      tabs: null,
      subFixed: false,
      over: null,
    };
    paintPageSub();
    var scope = host.querySelector(".den-scope");
    if (scope && typeof MutationObserver === "function")
      new MutationObserver(paintPageSub).observe(scope, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["hidden"],
      });
  }
  var tabSeq = 0;
  function tabIdOf(el, stem) {
    if (!el.id) el.id = "den-" + stem + "-" + ++tabSeq;
    return el.id;
  }
  function wireTabs(list, opts) {
    opts = opts || {};
    if (!list) return null;
    if (list._denTabs) list._denTabs.off();
    list.setAttribute("role", "tablist");
    function tabs() {
      return Array.prototype.slice.call(list.querySelectorAll('[role="tab"]'));
    }
    function panelOf(tab) {
      if (typeof opts.panelOf === "function") return opts.panelOf(tab);
      var id = tab.getAttribute("aria-controls");
      return id ? document.getElementById(id) : null;
    }
    tabs().forEach(function (tab) {
      var panel = panelOf(tab);
      tabIdOf(tab, "tab");
      if (!panel) return;
      tab.setAttribute("aria-controls", tabIdOf(panel, "tabpanel"));
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", tab.id);
    });
    function indexOf(t) {
      return typeof t === "number" ? t : tabs().indexOf(t);
    }
    function paint(i) {
      tabs().forEach(function (tab, j) {
        var on = j === i;
        tab.setAttribute("aria-selected", on ? "true" : "false");
        tab.setAttribute("tabindex", on ? "0" : "-1");
        tab.classList.toggle("active", on);
        var panel = panelOf(tab);
        if (panel) {
          panel.hidden = !on;
          panel.classList.toggle("active", on);
        }
      });
    }
    function select(t, focus) {
      var all = tabs();
      var i = indexOf(t);
      if (i < 0 || !all[i]) return;
      paint(i);
      if (focus) all[i].focus();
      if (typeof opts.onSelect === "function") opts.onSelect(all[i]);
    }
    function current() {
      var all = tabs();
      for (var i = 0; i < all.length; i++)
        if (all[i].getAttribute("aria-selected") === "true") return all[i];
      return all[0] || null;
    }
    function onClick(e) {
      var tab = e.target.closest && e.target.closest('[role="tab"]');
      if (!tab || !list.contains(tab)) return;
      e.preventDefault();
      select(tab, false);
    }
    function onKey(e) {
      var tab = e.target.closest && e.target.closest('[role="tab"]');
      if (!tab || !list.contains(tab)) return;
      var all = tabs();
      var i = all.indexOf(tab);
      var n = all.length;
      var next =
        e.key === "ArrowRight"
          ? (i + 1) % n
          : e.key === "ArrowLeft"
            ? (i - 1 + n) % n
            : e.key === "Home"
              ? 0
              : e.key === "End"
                ? n - 1
                : -1;
      if (next < 0) return;
      e.preventDefault();
      select(next, true);
    }
    list.addEventListener("click", onClick);
    list.addEventListener("keydown", onKey);
    var first =
      opts.selected != null ? indexOf(opts.selected) : indexOf(current());
    paint(first < 0 ? 0 : first);
    var api = {
      select: select,
      selected: current,
      tabs: tabs,
      off: function () {
        list.removeEventListener("click", onClick);
        list.removeEventListener("keydown", onKey);
        list._denTabs = null;
      },
    };
    list._denTabs = api;
    return api;
  }
  function pageTabs(spec) {
    if (!ph || !spec || !Array.isArray(spec.tabs)) return null;
    if (ph.tabs) ph.tabs.remove();
    var list = document.createElement("div");
    list.className = "ptabs den-ptabs";
    list.setAttribute("role", "tablist");
    if (spec.label) list.setAttribute("aria-label", String(spec.label));
    var panels = [];
    var sel = 0;
    spec.tabs.forEach(function (d, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "tab");
      if (d.id) b.setAttribute("data-tab", String(d.id));
      b.textContent = String(d.label || d.id || "");
      list.appendChild(b);
      panels.push(d.panel || null);
      if (spec.selected != null && d.id === spec.selected) sel = i;
    });
    ph.el.parentNode.insertBefore(list, ph.el.nextSibling);
    ph.tabs = list;
    var all = Array.prototype.slice.call(list.querySelectorAll('[role="tab"]'));
    return wireTabs(list, {
      panelOf: function (tab) {
        return panels[all.indexOf(tab)] || null;
      },
      selected: sel,
      onSelect: function (tab) {
        if (typeof spec.onSelect === "function")
          spec.onSelect(tab.getAttribute("data-tab"), tab);
      },
    });
  }
  function pageHeader() {
    if (!ph) return null;
    return {
      el: ph.el,
      h1: ph.h1,
      sub: ph.sub,
      act: ph.act,
      tabs: pageTabs,
      setSub: function (text) {
        ph.subFixed = text != null;
        if (text != null) ph.sub.textContent = String(text);
        else paintPageSub();
      },
      setScope: function (over) {
        ph.over = over || null;
        paintPageSub();
      },
    };
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", ensurePageHeader);
  else ensurePageHeader();

  var skip = host.querySelector(".den-skip");
  if (skip)
    skip.addEventListener("click", function (e) {
      var el = document.getElementById("den-content");
      if (!el) return;
      e.preventDefault();
      if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
      el.focus();
    });

  function setFavicon(href) {
    var links = document.querySelectorAll('link[rel~="icon"]');
    var link = document.getElementById("den-favicon");
    for (var i = 0; i < links.length; i++)
      if (links[i] !== link) links[i].remove();
    if (!link) {
      link = document.createElement("link");
      link.id = "den-favicon";
      link.rel = "icon";
      document.head.appendChild(link);
    }
    if (link.getAttribute("href") !== href) link.setAttribute("href", href);
  }
  setFavicon(
    "/theme-favicon?mode=" +
      (document.documentElement.dataset.mode === "light" ? "light" : "dark"),
  );

  document.body.classList.add("den-has-shell");
  applyState();
  renderRail();

  var SS_LAST_RUN = "__DEN_CLI__-last-run";
  var RUNS = [];
  var runSel = null;
  var DOCK_H = 170;
  var dockOpen = state.dock === true;
  var dockH = state.dockHeight >= 60 ? state.dockHeight : DOCK_H;
  var runSeqId = 0;
  var runListeners = [];
  function dockCap(h) {
    var max = Math.max(60, Math.floor((window.innerHeight || 800) * 0.5));
    return Math.round(Math.max(60, Math.min(h, max)));
  }
  var dock = document.createElement("div");
  dock.className = "den-dock";
  dock.id = "den-dock";
  if (dock.setAttribute) {
    dock.setAttribute("role", "region");
    dock.setAttribute("aria-label", t("runs.title"));
  }
  function placeDock() {
    if (document.body && document.body.appendChild)
      document.body.appendChild(dock);
  }
  placeDock();
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", placeDock);

  function runById(id) {
    for (var i = 0; i < RUNS.length; i++) if (RUNS[i].id === id) return RUNS[i];
    return null;
  }
  var runScope = null;
  var runAll = false;
  function inScope(r) {
    return (
      !runScope || runAll || !r.ws.length || r.ws.indexOf(runScope.ws) >= 0
    );
  }
  function visibleRuns() {
    return RUNS.filter(inScope);
  }
  function selectedRun() {
    var shown = visibleRuns();
    var r = runById(runSel);
    return (r && inScope(r) ? r : null) || shown[shown.length - 1] || null;
  }
  function runsChanged() {
    runListeners.forEach(function (fn) {
      try {
        fn();
      } catch (e) {
        /* empty */
      }
    });
    try {
      window.dispatchEvent(new CustomEvent("den:runs"));
    } catch (e) {
      /* empty */
    }
  }
  function rememberDock() {
    if (state.dock === dockOpen) return Promise.resolve(true);
    state.dock = dockOpen;
    return saveShell({ dock: dockOpen });
  }
  function dockFromPrefs() {
    var h = state.dockHeight >= 60 ? state.dockHeight : DOCK_H;
    if (dockOpen === (state.dock === true) && h === dockH) return;
    dockOpen = state.dock === true;
    dockH = h;
    var out = outEl();
    if (out) out.style.height = dockCap(dockH) + "px";
    renderDock();
  }
  function secs(ms) {
    return num(Math.max(0, ms) / 1000, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
  }
  function dotClass(r) {
    if (r.running) return "run";
    if (r.error) return "bad";
    if (r.done) return "";
    return "off";
  }
  function runTitle(r) {
    if (r.running) return r.label;
    if (r.done && r.endedAt)
      return (
        r.label +
        " · " +
        t(r.error ? "dock.failed" : "dock.done", {
          s: secs(r.endedAt - r.startedAt),
        })
      );
    return r.label;
  }
  function lastRunHere() {
    try {
      var l = JSON.parse(sessionStorage.getItem(SS_LAST_RUN) || "null");
      var here = location.pathname + location.search;
      return l && l.page && l.page !== here ? l : null;
    } catch (e) {
      return null;
    }
  }

  function barHtml() {
    var sel = selectedRun();
    var shown = visibleRuns();
    var tabs = shown.length
      ? shown
          .map(function (r) {
            var on = sel && sel.id === r.id;
            return (
              '<span class="den-rtab-w">' +
              '<button type="button" class="den-rtab' +
              (r.closable ? " den-x" : "") +
              '" role="tab" id="den-rtab-' +
              r.n +
              '" data-rsel="' +
              r.n +
              '" aria-selected="' +
              (on ? "true" : "false") +
              '" aria-controls="den-dock-out" tabindex="' +
              (on ? "0" : "-1") +
              '" title="' +
              esc(runTitle(r)) +
              '"' +
              (r.closable ? ' aria-keyshortcuts="Delete"' : "") +
              '><span class="den-dot ' +
              dotClass(r) +
              '" aria-hidden="true"></span>' +
              esc(r.label) +
              (r.running
                ? '<span class="den-sr">, ' +
                  esc(t("runs.n", { n: 1 })) +
                  "</span>"
                : r.error
                  ? '<span class="den-sr">, ' + esc(t("dock.err")) + "</span>"
                  : "") +
              "</button>" +
              (r.closable
                ? '<button type="button" class="den-rtab-x" tabindex="-1" data-rclose="' +
                  r.n +
                  '" aria-label="' +
                  esc(t("dock.closeRun", { s: r.label })) +
                  '" title="' +
                  esc(t("dock.closeRun", { s: r.label })) +
                  '"><span aria-hidden="true">×</span></button>'
                : "") +
              "</span>"
            );
          })
          .join("")
      : "<span>" + esc(t("runs.none")) + "</span>";
    var acts = "";
    if (dockOpen && sel) {
      (sel.actions || []).forEach(function (a, i) {
        acts +=
          '<button type="button" class="den-ib" data-ract="' +
          i +
          '"' +
          (a.title ? ' title="' + esc(a.title) + '"' : "") +
          ">" +
          esc(a.label) +
          "</button>";
      });
      acts +=
        '<button type="button" class="den-ib" data-dock="copy">' +
        esc(t("dock.copy")) +
        "</button>" +
        '<button type="button" class="den-ib" data-dock="clear">' +
        esc(t("dock.clear")) +
        "</button>";
    }
    return (
      "<b>" +
      esc(t("runs.title")) +
      "</b>" +
      '<div class="den-runs-l"' +
      (shown.length
        ? ' role="tablist" aria-label="' + esc(t("runs.title")) + '"'
        : "") +
      ">" +
      tabs +
      "</div>" +
      (acts ? '<span class="den-dock-acts">' + acts + "</span>" : "") +
      (runScope && RUNS.length
        ? '<button type="button" class="den-ib" data-dock="all" aria-pressed="' +
          (runAll ? "true" : "false") +
          '" title="' +
          esc(t(runAll ? "runs.allOn" : "runs.allTip", { ws: runScope.ws })) +
          '">' +
          esc(t("runs.all")) +
          "</button>"
        : "") +
      '<button type="button" class="den-ib" data-act="dock" aria-expanded="' +
      (dockOpen ? "true" : "false") +
      '" aria-controls="den-dock-out">' +
      esc(dockOpen ? t("dock.close") + " ▾" : t("dock.show") + " ▴") +
      "</button>"
    );
  }
  var shownRun = null;
  var pending = [];
  var rafId = null;
  function lineSpan(l) {
    var span = document.createElement("span");
    if (l.cls) span.className = l.cls;
    span.textContent = l.text + "\n";
    l.el = span;
    return span;
  }
  function outEl() {
    return dock.querySelector ? dock.querySelector("#den-dock-out") : null;
  }
  function fillOut() {
    var out = outEl();
    if (!out) return;
    pending = [];
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    var sel = selectedRun();
    shownRun = sel;
    out.innerHTML = "";
    if (sel) out.setAttribute("aria-labelledby", "den-rtab-" + sel.n);
    else out.removeAttribute("aria-labelledby");
    if (!sel) {
      out.textContent = t("runs.empty");
      var last = lastRunHere();
      if (last) {
        out.appendChild(document.createTextNode(" "));
        var a = document.createElement("a");
        a.href = last.page;
        a.textContent = t("dock.last", { s: last.label });
        out.appendChild(a);
      }
      return;
    }
    var frag = document.createDocumentFragment();
    sel.lines.forEach(function (l) {
      frag.appendChild(lineSpan(l));
    });
    out.appendChild(frag);
    if (sel.autoScroll) out.scrollTop = out.scrollHeight;
  }
  function flush() {
    rafId = null;
    var out = outEl();
    var batch = pending;
    pending = [];
    if (!out || !shownRun || !batch.length) return;
    var frag = document.createDocumentFragment();
    batch.forEach(function (l) {
      if (shownRun.lines.indexOf(l) >= 0) frag.appendChild(lineSpan(l));
    });
    out.appendChild(frag);
    if (shownRun.max)
      while (out.childElementCount > shownRun.max)
        out.removeChild(out.firstChild);
    if (shownRun.autoScroll) out.scrollTop = out.scrollHeight;
  }
  function renderDock() {
    if (!dock.querySelector) return;
    var bar = dock.querySelector(".den-bar");
    if (!bar) {
      dock.innerHTML =
        '<div class="den-dock-grip" aria-hidden="true" title="' +
        esc(t("dock.resize")) +
        '"></div><div class="den-bar"></div>';
      bar = dock.querySelector(".den-bar");
    }
    var focusSel =
      document.activeElement && dock.contains(document.activeElement)
        ? document.activeElement.getAttribute("data-rsel") ||
          document.activeElement.getAttribute("data-act") ||
          document.activeElement.getAttribute("data-dock")
        : null;
    bar.innerHTML = barHtml();
    dock.classList.toggle("open", dockOpen);
    var out = outEl();
    if (dockOpen && !out) {
      out = document.createElement("pre");
      out.id = "den-dock-out";
      out.setAttribute("role", "tabpanel");
      out.tabIndex = 0;
      out.style.height = dockCap(dockH) + "px";
      out.addEventListener("scroll", function () {
        if (!shownRun) return;
        shownRun.autoScroll =
          out.scrollHeight - out.scrollTop <= out.clientHeight + 20;
      });
      dock.appendChild(out);
      fillOut();
    } else if (!dockOpen && out) {
      out.remove();
      shownRun = null;
    } else if (out && selectedRun() !== shownRun) fillOut();
    if (focusSel) {
      var back =
        bar.querySelector('[data-rsel="' + focusSel + '"]') ||
        bar.querySelector('[data-act="' + focusSel + '"]') ||
        bar.querySelector('[data-dock="' + focusSel + '"]');
      if (back) back.focus();
    }
    var on = bar.querySelector('.den-rtab[aria-selected="true"]');
    if (on && on.scrollIntoView)
      on.scrollIntoView({ block: "nearest", inline: "nearest" });
    var chip = document.getElementById("den-runs");
    if (chip) {
      chip.setAttribute("aria-expanded", dockOpen ? "true" : "false");
      chip.setAttribute("aria-controls", "den-dock");
    }
  }

  function addRun(id, label, opts) {
    id = String(id);
    opts = opts || {};
    var r = runById(id);
    if (!r) {
      r = {
        id: id,
        n: ++runSeqId,
        label: String(label == null ? id : label),
        lines: [],
        running: false,
        done: false,
        error: false,
        startedAt: Date.now(),
        endedAt: null,
        autoScroll: true,
        closable: true,
        doneLine: true,
        max: 0,
        actions: [],
        keyed: {},
        ws: [],
        ranAt: null,
      };
      RUNS.push(r);
    } else if (label != null) r.label = String(label);
    [].concat(opts.ws == null ? [] : opts.ws).forEach(function (w) {
      if (w && r.ws.indexOf(String(w)) < 0) r.ws.push(String(w));
    });
    [
      "closable",
      "doneLine",
      "max",
      "onClose",
      "onSelect",
      "onClear",
      "actions",
    ].forEach(function (k) {
      if (opts[k] !== undefined) r[k] = opts[k];
    });
    if (opts.running !== undefined) markRunning(r, !!opts.running);
    if (opts.error !== undefined) r.error = !!opts.error;
    return r;
  }
  function markRunning(r, on) {
    if (on && !r.running) {
      r.ranAt = Date.now();
      r.endedAt = null;
    } else if (!on && r.running) r.endedAt = Date.now();
    r.running = on;
  }
  var runsApi = {
    add: function (id, label, opts) {
      var r = addRun(id, label, opts);
      if (opts && opts.select) runSel = r.id;
      if (opts && opts.open === true) {
        dockOpen = true;
        rememberDock();
      }
      renderDock();
      runsChanged();
      return r.id;
    },
    start: function (id, label, opts) {
      opts = opts || {};
      var r = addRun(id, label, opts);
      r.running = opts.running !== false;
      r.done = false;
      r.error = false;
      r.startedAt = Date.now();
      r.ranAt = r.startedAt;
      r.endedAt = null;
      if (opts.clear) {
        r.lines = [];
        r.keyed = {};
        if (shownRun === r) shownRun = null;
      }
      if (opts.select !== false) runSel = r.id;
      if (opts.open === true) {
        dockOpen = true;
        rememberDock();
      }
      renderDock();
      runsChanged();
      return r.id;
    },
    append: function (id, text, cls, o) {
      var r = runById(String(id));
      if (!r) return;
      var key = o && o.key;
      if (key != null && r.keyed[key] && r.lines.indexOf(r.keyed[key]) >= 0) {
        var l0 = r.keyed[key];
        l0.text = String(text);
        if (l0.el && shownRun === r) l0.el.textContent = l0.text + "\n";
        if (shownRun === r && r.autoScroll) {
          var o0 = outEl();
          if (o0) o0.scrollTop = o0.scrollHeight;
        }
        return;
      }
      var l = { text: String(text), cls: cls || "" };
      if (key != null) r.keyed[key] = l;
      r.lines.push(l);
      if (r.max && r.lines.length > r.max)
        r.lines.splice(0, r.lines.length - r.max);
      if (shownRun === r) {
        pending.push(l);
        if (rafId === null) rafId = requestAnimationFrame(flush);
      }
    },
    finish: function (id, o) {
      var r = runById(String(id));
      if (!r) return;
      var ok = !(o && o.ok === false);
      r.running = false;
      r.done = true;
      r.error = !ok;
      r.endedAt = Date.now();
      if (r.doneLine)
        runsApi.append(
          r.id,
          (ok ? "✓ " : "✗ ") +
            t(ok ? "dock.done" : "dock.failed", {
              s: secs(r.endedAt - r.startedAt),
            }),
          ok ? "done-ok" : "done-fail",
        );
      renderDock();
      runsChanged();
    },
    set: function (id, o) {
      var r = runById(String(id));
      if (!r || !o) return;
      if (o.label != null) r.label = String(o.label);
      if (o.running !== undefined) markRunning(r, !!o.running);
      if (o.error !== undefined) r.error = !!o.error;
      if (o.actions !== undefined) r.actions = o.actions || [];
      renderDock();
      runsChanged();
    },
    select: function (id, o) {
      var r = runById(String(id));
      if (!r) return;
      runSel = r.id;
      if (o && o.open === true) {
        dockOpen = true;
        rememberDock();
      }
      renderDock();
    },
    clear: function (id) {
      var r = runById(String(id == null ? runSel : id));
      if (!r) return;
      r.lines = [];
      r.keyed = {};
      if (shownRun === r) fillOut();
    },
    remove: function (id) {
      var r = runById(String(id));
      if (!r) return;
      RUNS.splice(RUNS.indexOf(r), 1);
      if (runSel === r.id) {
        var last = RUNS[RUNS.length - 1];
        runSel = last ? last.id : null;
      }
      if (shownRun === r) shownRun = null;
      renderDock();
      runsChanged();
    },
    show: function () {
      dockOpen = true;
      rememberDock();
      renderDock();
    },
    hide: function () {
      dockOpen = false;
      rememberDock();
      renderDock();
    },
    toggle: function () {
      dockOpen = !dockOpen;
      rememberDock();
      renderDock();
      return dockOpen;
    },
    isOpen: function () {
      return dockOpen;
    },
    has: function (id) {
      return !!runById(String(id));
    },
    list: function () {
      return RUNS.map(function (r) {
        return {
          id: r.id,
          label: r.label,
          running: r.running,
          done: r.done,
          error: r.error,
          lines: r.lines.length,
          ws: r.ws.slice(),
          ranAt: r.ranAt,
          endedAt: r.endedAt,
          shown: inScope(r),
        };
      });
    },
    scope: function (o) {
      var ws = o && o.ws ? String(o.ws) : null;
      if ((runScope && runScope.ws) === ws) return;
      runScope = ws ? { ws: ws } : null;
      runAll = false;
      renderDock();
      runsChanged();
    },
    selected: function () {
      var r = selectedRun();
      return r ? r.id : null;
    },
    text: function (id) {
      var r = runById(String(id == null ? runSel : id)) || selectedRun();
      return r
        ? r.lines
            .map(function (l) {
              return l.text + "\n";
            })
            .join("")
        : "";
    },
    running: function () {
      return RUNS.filter(function (r) {
        return r.running;
      }).length;
    },
    onChange: function (fn) {
      if (typeof fn === "function") runListeners.push(fn);
    },
  };

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText)
      return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (e) {
        ok = false;
      }
      ta.remove();
      if (ok) resolve();
      else reject(new Error("copy failed"));
    });
  }
  function runOfEl(el, attr) {
    var n = Number(el.getAttribute(attr));
    for (var i = 0; i < RUNS.length; i++) if (RUNS[i].n === n) return RUNS[i];
    return null;
  }
  function closeRun(r) {
    if (typeof r.onClose === "function") r.onClose(r.id);
    else runsApi.remove(r.id);
  }
  if (dock.addEventListener) {
    dock.addEventListener("click", function (e) {
      var tgt = e.target && e.target.closest ? e.target : null;
      if (!tgt) return;
      var x = tgt.closest("[data-rclose]");
      if (x) {
        var rx = runOfEl(x, "data-rclose");
        if (rx) closeRun(rx);
        return;
      }
      var tab = tgt.closest("[data-rsel]");
      if (tab) {
        var rt = runOfEl(tab, "data-rsel");
        if (!rt) return;
        runsApi.select(rt.id, { open: true });
        if (typeof rt.onSelect === "function") rt.onSelect(rt.id);
        return;
      }
      if (tgt.closest('[data-act="dock"]')) {
        runsApi.toggle();
        return;
      }
      var act = tgt.closest("[data-ract]");
      var sel = selectedRun();
      if (act && sel) {
        var a = (sel.actions || [])[Number(act.getAttribute("data-ract"))];
        if (a && typeof a.run === "function") a.run(sel.id);
        return;
      }
      var d = tgt.closest("[data-dock]");
      if (d && d.getAttribute("data-dock") === "all") {
        runAll = !runAll;
        renderDock();
        runsChanged();
        return;
      }
      if (!d || !sel) return;
      if (d.getAttribute("data-dock") === "clear") {
        runsApi.clear(sel.id);
        if (typeof sel.onClear === "function") sel.onClear(sel.id);
      } else {
        var btn = d;
        copyText(runsApi.text(sel.id))
          .then(function () {
            btn.textContent = t("dock.copied");
            setTimeout(function () {
              btn.textContent = t("dock.copy");
            }, 1500);
          })
          .catch(function () {});
      }
    });
    dock.addEventListener("keydown", function (e) {
      var tab = e.target && e.target.closest && e.target.closest("[data-rsel]");
      if (!tab) return;
      var r = runOfEl(tab, "data-rsel");
      var shown = visibleRuns();
      var i = shown.indexOf(r);
      var next =
        e.key === "ArrowRight"
          ? (i + 1) % shown.length
          : e.key === "ArrowLeft"
            ? (i - 1 + shown.length) % shown.length
            : e.key === "Home"
              ? 0
              : e.key === "End"
                ? shown.length - 1
                : -1;
      if (e.key === "Delete" && r && r.closable) {
        e.preventDefault();
        closeRun(r);
        var stop = dock.querySelector('.den-rtab[tabindex="0"]');
        if (stop) stop.focus();
        return;
      }
      if (next < 0 || !shown[next]) return;
      e.preventDefault();
      runsApi.select(shown[next].id, { open: dockOpen });
      if (typeof shown[next].onSelect === "function")
        shown[next].onSelect(shown[next].id);
      var to = dock.querySelector('[data-rsel="' + shown[next].n + '"]');
      if (to) to.focus();
    });
    var drag = null;
    dock.addEventListener("mousedown", function (e) {
      if (!e.target.closest || !e.target.closest(".den-dock-grip")) return;
      var out = outEl();
      if (!out) return;
      drag = { y: e.clientY, h: out.offsetHeight };
      document.body.style.cursor = "ns-resize";
      document.body.style.userSelect = "none";
      e.preventDefault();
    });
    document.addEventListener("mousemove", function (e) {
      if (!drag) return;
      var out = outEl();
      if (!out) return;
      dockH = dockCap(drag.h + drag.y - e.clientY);
      out.style.height = dockH + "px";
    });
    document.addEventListener("mouseup", function () {
      if (!drag) return;
      drag = null;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      if (state.dockHeight !== dockH) {
        state.dockHeight = dockH;
        saveShell({ dockHeight: dockH });
      }
    });
  }
  renderDock();

  function apiError(message, o) {
    var e = new Error(message);
    e.name = "DenApiError";
    e.denApi = true;
    e.status = o.status || 0;
    e.code = o.code || (o.network ? "network" : "http_" + e.status);
    e.requestId = o.requestId || null;
    e.method = o.method;
    e.url = o.url;
    e.network = !!o.network;
    e.data = o.data === undefined ? null : o.data;
    e.retry = o.retry || null;
    return e;
  }
  function pathOf(url) {
    return String(url || "").split("?")[0];
  }
  function api(method, url, body, opts) {
    opts = opts || {};
    method = String(method || "GET").toUpperCase();
    var init = { method: method, headers: {} };
    if (body !== undefined && body !== null) {
      init.headers["Content-Type"] = "application/json";
      init.body = typeof body === "string" ? body : JSON.stringify(body);
    }
    if (opts.signal) init.signal = opts.signal;
    if (opts.keepalive) init.keepalive = true;
    if (opts.headers)
      for (var h in opts.headers) init.headers[h] = opts.headers[h];
    var what = method + " " + pathOf(url);
    var retry =
      opts.retry ||
      (method === "GET"
        ? function () {
            location.reload();
          }
        : function () {
            return api(method, url, body, opts).then(function () {
              toast(t("api.retried"));
            });
          });
    return fetch(url, init).then(
      function (r) {
        var get = function (k) {
          return r.headers && r.headers.get ? r.headers.get(k) || "" : "";
        };
        var isJson = /json/.test(get("Content-Type"));
        var parsed = isJson
          ? r.json().catch(function () {
              return null;
            })
          : typeof r.text === "function"
            ? r.text()
            : Promise.resolve(null);
        return parsed.then(function (data) {
          var failed =
            !r.ok || (data && typeof data === "object" && data.ok === false);
          if (!failed) return data;
          var msg =
            data && typeof data === "object" && typeof data.error === "string"
              ? data.error
              : typeof data === "string" && data.trim()
                ? data.trim().slice(0, 300)
                : t("api.failed", { what: what }) + " (" + r.status + ")";
          if (
            data &&
            data.code === "signin_required" &&
            (data.scope === "agents" || data.scope === "terminal")
          ) {
            var cmd = /`([^`]+)`/.exec(String(data.error || ""));
            msg =
              (data.scope === "agents"
                ? t("err.signin.agents")
                : t("err.signin.terminal")) +
              (cmd ? ". " + t("err.signin.lead", { cmd: cmd[1] }) : "");
          } else if (data && data.code === "signin_required") {
            msg = t("shell.signin.line");
            signinBanner({ signedIn: false, csrf: null });
          }
          throw apiError(msg, {
            status: r.status,
            code: data && typeof data === "object" ? data.code : null,
            requestId:
              (data && typeof data === "object" && data.requestId) ||
              get("X-Request-Id") ||
              null,
            method: method,
            url: url,
            data: data,
            retry: retry,
          });
        });
      },
      function (err) {
        if (err && err.name === "AbortError") throw err;
        throw apiError(t("api.network", { what: what }), {
          network: true,
          method: method,
          url: url,
          retry: retry,
        });
      },
    );
  }
  function errorDetails(err) {
    return [
      "Den " + (versionText() || "unknown"),
      (err.method || "GET") + " " + pathOf(err.url),
      "Status " + (err.network ? "no answer" : err.status),
      "Code " + (err.code || ""),
      "Request " + (err.requestId || "none"),
      "Message " + err.message,
      "Page " + location.pathname,
      "Time " + new Date().toISOString(),
    ].join("\n");
  }
  function versionText() {
    var v =
      document.querySelector && document.querySelector("#version-pill .v-txt");
    var s = v ? String(v.textContent || "").replace(/^v/, "") : "";
    return s && s !== "…" ? s : "";
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText)
      return navigator.clipboard.writeText(text).catch(function () {});
    return Promise.resolve();
  }
  var errToastTimer = null;
  function errorToast(err) {
    if (!document.body || !document.createElement) return;
    var old = document.querySelector && document.querySelector(".den-toast");
    if (old && old.remove) old.remove();
    clearTimeout(toastTimer);
    clearTimeout(errToastTimer);
    var el = document.createElement("div");
    el.className = "den-toast den-toast-err";
    el.setAttribute("role", "alert");
    el.innerHTML =
      '<span class="den-te-ic" aria-hidden="true">⚠</span>' +
      '<span class="den-te-msg"><span class="den-te-t"></span>' +
      (err.requestId
        ? '<span class="den-te-id">' +
          esc(t("api.request", { id: err.requestId })) +
          "</span>"
        : "") +
      "</span>" +
      (err.retry
        ? '<button type="button" class="den-tbtn" data-te="retry">' +
          esc(t("api.retry")) +
          "</button>"
        : "") +
      '<button type="button" class="den-tbtn" data-te="copy">' +
      esc(t("api.copy")) +
      "</button>" +
      '<button type="button" class="den-tx" data-te="close" aria-label="' +
      esc(t("api.close")) +
      '">×</button>';
    el.querySelector(".den-te-t").textContent = err.message;
    var hold = false;
    var arm = function () {
      clearTimeout(errToastTimer);
      errToastTimer = setTimeout(function () {
        if (!hold && el.remove) el.remove();
      }, 12000);
    };
    el.addEventListener("mouseenter", function () {
      hold = true;
    });
    el.addEventListener("mouseleave", function () {
      hold = false;
      arm();
    });
    el.addEventListener("focusin", function () {
      hold = true;
    });
    el.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-te]");
      if (!b) return;
      var act = b.getAttribute("data-te");
      if (act === "close") el.remove();
      else if (act === "copy")
        copyText(errorDetails(err)).then(function () {
          b.textContent = t("api.copied");
        });
      else if (act === "retry") {
        el.remove();
        try {
          var p = err.retry();
          if (p && typeof p.catch === "function")
            p.catch(function (again) {
              if (again && again.denApi) errorToast(again);
            });
        } catch (again) {
          if (again && again.denApi) errorToast(again);
        }
      }
    });
    document.body.appendChild(el);
    clearOfMarked(el);
    arm();
  }
  if (typeof window.addEventListener === "function")
    window.addEventListener("unhandledrejection", function (e) {
      var r = e && e.reason;
      if (!r || !r.denApi) return;
      if (e.preventDefault) e.preventDefault();
      errorToast(r);
    });

  var BANNERS = {};
  function bannerSpot() {
    var main =
      document.getElementById && document.getElementById("den-content");
    var acts = Object.keys(BANNERS).some(function (id) {
      return BANNERS[id].action;
    });
    var over =
      acts &&
      main &&
      document.querySelector("dialog.dn[open]:not(.dn-skel) .dn-panes");
    return over || main;
  }
  function bannerHost() {
    var main = bannerSpot();
    if (!main) return null;
    var box = document.getElementById("den-banners");
    if (!box) {
      box = document.createElement("div");
      box.id = "den-banners";
      box.className = "den-banners";
      box.setAttribute("aria-live", "polite");
    }
    if (main.firstChild !== box) main.insertBefore(box, main.firstChild);
    var pad = 0;
    try {
      pad = parseFloat(getComputedStyle(main).paddingLeft) || 0;
    } catch (e) {
      pad = 0;
    }
    box.classList.toggle("den-banners-inset", pad >= 12);
    return box;
  }
  function showBanner(id, b) {
    BANNERS[id] = b;
    paintBanners();
  }
  function hideBanner(id) {
    if (!BANNERS[id]) return;
    delete BANNERS[id];
    paintBanners();
  }
  function paintBanners() {
    var box = bannerHost();
    if (!box) {
      if (document.readyState === "loading")
        document.addEventListener("DOMContentLoaded", paintBanners, {
          once: true,
        });
      return;
    }
    var ids = Object.keys(BANNERS);
    box.hidden = ids.length === 0;
    box.innerHTML = ids
      .map(function (id) {
        var b = BANNERS[id];
        return (
          '<div class="den-banner warn" data-banner="' +
          esc(id) +
          '" role="status"><span class="den-bn-ic" aria-hidden="true">' +
          (b.tone === "addr" ? "●" : "⚠") +
          "</span>" +
          (b.tone === "addr" ? '<span class="den-bn-body">' : "") +
          (b.title ? "<b>" + esc(b.title) + "</b>" : "") +
          '<span class="den-bn-t">' +
          esc(b.text) +
          "</span>" +
          (b.note ? '<span class="den-bn-n">' + esc(b.note) + "</span>" : "") +
          (b.link
            ? '<a class="den-bn-a" href="' +
              esc(b.link.href) +
              '">' +
              esc(b.link.label) +
              "</a>"
            : "") +
          (b.tone === "addr" ? "</span>" : "") +
          (b.dismiss
            ? '<button type="button" class="den-bn-x" data-bn-x="' +
              esc(id) +
              '" aria-label="' +
              esc(b.dismiss.label) +
              '">×</button>'
            : "") +
          (b.action
            ? '<button type="button" class="den-tbtn" data-bn-act="' +
              esc(id) +
              '">' +
              esc(b.action.label) +
              "</button>"
            : "") +
          "</div>"
        );
      })
      .join("");
  }
  if (typeof MutationObserver !== "undefined")
    new MutationObserver(function (list) {
      for (var i = 0; i < list.length; i++)
        if (list[i].target.matches && list[i].target.matches("dialog.dn")) {
          var box = document.getElementById("den-banners");
          if (!box || box.parentNode !== bannerSpot()) paintBanners();
          return;
        }
    }).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["open"],
      subtree: true,
    });
  document.addEventListener("click", function (e) {
    var x = e.target && e.target.closest && e.target.closest("[data-bn-x]");
    if (x) {
      var bx = BANNERS[x.getAttribute("data-bn-x")];
      if (bx && bx.dismiss) bx.dismiss.run();
      return;
    }
    var b = e.target && e.target.closest && e.target.closest("[data-bn-act]");
    if (!b) return;
    var ban = BANNERS[b.getAttribute("data-bn-act")];
    if (ban && ban.action) ban.action.run();
  });

  document.addEventListener(
    "click",
    function (e) {
      if (!e.isTrusted) return;
      var a = e.target && e.target.closest && e.target.closest("a[href]");
      if (!a) return;
      var u;
      try {
        u = new URL(a.href, location.href);
      } catch (_) {
        return;
      }
      if (u.origin !== location.origin) return;
      var deep = /^\/p\/[^/]+\/agents\/[^/]+\/?$/.test(u.pathname);
      var page = /^\/(agents|terminals)\/?$/.test(u.pathname);
      if (
        !deep &&
        !(page && (u.searchParams.get("open") || u.searchParams.get("agent")))
      )
        return;
      u.searchParams.set("claim", "1");
      a.href = u.href;
    },
    true,
  );

  var UPD_SS = "den.update.dismissed";
  var upd = { pill: null, version: null, want: null, loading: null };
  function updDismissed(v) {
    try {
      return sessionStorage.getItem(UPD_SS) === v;
    } catch (e) {
      return false;
    }
  }
  function unsavedText() {
    var els = document.querySelectorAll(
      "textarea:not(.xterm-helper-textarea), form input, [contenteditable='true']",
    );
    var skip = /^(hidden|checkbox|radio|button|submit|reset|file|range|color)$/;
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.closest && el.closest(".den-upd")) continue;
      if (el.isContentEditable && el.tagName !== "TEXTAREA") {
        if ((el.textContent || "").trim()) return true;
        continue;
      }
      if (el.tagName === "INPUT" && skip.test(el.type || "")) continue;
      if (el.value !== el.defaultValue && String(el.value || "").trim() !== "")
        return true;
    }
    return false;
  }
  function loadUpdatePill() {
    if (upd.loading) return upd.loading;
    var css = new Promise(function (resolve) {
      if (document.getElementById("den-upd-css")) return resolve();
      var l = document.createElement("link");
      l.id = "den-upd-css";
      l.rel = "stylesheet";
      l.href = "/kit/update-pill.css";
      l.onload = l.onerror = function () {
        resolve();
      };
      document.head.appendChild(l);
    });
    upd.loading = Promise.all([import("/kit/update-pill.js"), css]).then(
      function (r) {
        return r[0].showUpdate;
      },
    );
    return upd.loading;
  }
  function hideUpdate() {
    if (upd.pill) upd.pill.hide();
    upd.pill = null;
    upd.version = null;
  }
  function updReload() {
    import("/updates/ui/restart-den.js")
      .then(function (m) {
        return m.restartDen({ from: "update-pill" });
      })
      .then(function (info) {
        if (info) location.reload();
      });
  }
  function setEngine(info) {
    var v = info && info.stale ? String(info.onDisk || "?") : null;
    upd.want = v;
    if (!v || updDismissed(v)) return hideUpdate();
    if (upd.pill && upd.version === v) return;
    loadUpdatePill().then(
      function (showUpdate) {
        if (upd.want !== v || updDismissed(v)) return;
        if (upd.pill && upd.version === v) return;
        hideUpdate();
        upd.version = v;
        upd.pill = showUpdate({
          message: t("upd.msg"),
          reloadLabel: t("upd.reload"),
          dismissLabel: t("upd.notNow"),
          cancelLabel: t("upd.cancel"),
          region: t("upd.region"),
          askFirst: function () {
            return unsavedText() ? { message: t("upd.ask") } : null;
          },
          onReload: updReload,
          onDismiss: function () {
            upd.pill = null;
            upd.version = null;
            try {
              sessionStorage.setItem(UPD_SS, v);
            } catch (e) {
              /* empty */
            }
          },
        });
      },
      function () {
        upd.loading = null;
      },
    );
  }
  if (host.dataset.engineStale) {
    try {
      var eng = JSON.parse(host.dataset.engineStale);
      eng.stale = true;
      setEngine(eng);
    } catch (e) {
      /* empty */
    }
  }

  var EDGE_LS = "den.edgeExposed.dismissed";
  var edgeDismissed = false;
  try {
    edgeDismissed = localStorage.getItem(EDGE_LS) === "1";
  } catch (e) {
    edgeDismissed = false;
  }
  if (host.dataset.edgeExposed && !edgeDismissed)
    showBanner("edge-exposed", {
      text: host.dataset.edgeExposed,
      action: {
        label: t("api.close"),
        run: function () {
          try {
            localStorage.setItem(EDGE_LS, "1");
          } catch (e) {
            /* empty */
          }
          hideBanner("edge-exposed");
        },
      },
    });

  var ADDR_LS = "den.address.banner";
  function navHref(id) {
    for (var i = 0; i < NAV.length; i++)
      if (NAV[i].id === id) return NAV[i].href;
    return "/";
  }
  function addressBannerText(s) {
    var host = "";
    try {
      host = new URL(s.wanted).hostname;
    } catch (e) {
      host = String(s.wanted || "");
    }
    if (s.wantedAnswer !== "other")
      return t("edgeAddr.banner.none", { host: host });
    if (s.owner)
      return t("edgeAddr.banner.held", {
        port: s.port,
        owner: s.owner.owner,
        name: s.owner.name,
        host: host,
      });
    if (s.answeredAs)
      return t("edgeAddr.banner.heldBare", {
        port: s.port,
        owner: s.answeredAs,
        host: host,
      });
    return t("edgeAddr.banner.unknown", { port: s.port, host: host });
  }
  function addressBanner() {
    var seen = null;
    try {
      seen = localStorage.getItem(ADDR_LS);
    } catch (e) {
      seen = null;
    }
    fetch("/api/edge/address", { cache: "no-store" })
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (s) {
        if (
          !s ||
          !s.wanted ||
          !s.address ||
          s.wantedAnswer !== "other" ||
          s.address === s.wanted ||
          seen === s.address
        )
          return;
        try {
          localStorage.setItem(ADDR_LS, s.address);
        } catch (e) {
          /* empty */
        }
        showBanner("den-address", {
          tone: "addr",
          title: t("edgeAddr.banner.title", { address: s.address }),
          text: addressBannerText(s),
          link: { href: navHref("edge"), label: t("edgeAddr.banner.fix") },
          dismiss: {
            label: t("edgeAddr.banner.dismiss"),
            run: function () {
              hideBanner("den-address");
            },
          },
        });
      })
      .catch(function () {
        /* empty */
      });
  }
  window.addEventListener("den:address-changed", function () {
    hideBanner("den-address");
  });

  var configBad = host.dataset.configInvalid === "1";
  var apiOffPage = host.dataset.apiOff === "1";
  function apiOff() {
    return apiOffPage;
  }
  function configInvalid() {
    return configBad || apiOffPage;
  }
  if (!apiOffPage) addressBanner();
  function markConfigInvalid() {
    if (configBad) return;
    configBad = true;
    try {
      window.dispatchEvent(new CustomEvent("den:config-invalid"));
    } catch (e) {
      /* empty */
    }
  }

  var server = {
    up: true,
    downs: 0,
    delay: 0,
    timer: null,
    tick: null,
    nextAt: 0,
  };
  var baseFetch =
    typeof window.fetch === "function" ? window.fetch.bind(window) : null;
  var NO_BODY = { 204: 1, 205: 1, 304: 1 };
  function readRefusal(input, r) {
    if (
      !r ||
      r.ok ||
      !r.body ||
      NO_BODY[r.status] ||
      typeof Response !== "function" ||
      !sameOrigin(input)
    )
      return r;
    return r.text().then(
      function (text) {
        try {
          return new Response(text, {
            status: r.status,
            statusText: r.statusText,
            headers: r.headers,
          });
        } catch (e) {
          return r;
        }
      },
      function () {
        return r;
      },
    );
  }
  var rawFetch = baseFetch
    ? function (input, init) {
        return baseFetch(input, init).then(function (r) {
          return readRefusal(input, r);
        });
      }
    : null;
  function sameOrigin(input) {
    var u =
      typeof input === "string"
        ? input
        : input && (typeof input.url === "string" ? input.url : input.href);
    if (!u) return false;
    if (u.charAt(0) === "/" && u.charAt(1) !== "/") return true;
    try {
      return new URL(u, location.href).origin === location.origin;
    } catch (e) {
      return false;
    }
  }
  function serverState(up) {
    if (server.up === up) return;
    server.up = up;
    if (document.body && document.body.classList)
      document.body.classList.toggle("den-server-down", !up);
    try {
      window.dispatchEvent(
        new CustomEvent("den:server", { detail: { up: up } }),
      );
    } catch (e) {
      /* empty */
    }
  }
  function paintDown() {
    var left = Math.max(0, Math.ceil((server.nextAt - Date.now()) / 1000));
    showBanner("net", {
      text: t("net.down"),
      note: left > 0 ? t("net.next", { s: left }) : "",
      action: { label: t("net.now"), run: probeNow },
    });
  }
  function serverUnreachable() {
    if (!server.up) return;
    server.downs++;
    serverState(false);
    server.delay = 1000;
    scheduleProbe();
  }
  function scheduleProbe() {
    clearTimeout(server.timer);
    clearInterval(server.tick);
    server.nextAt = Date.now() + server.delay;
    paintDown();
    server.tick = setInterval(paintDown, 1000);
    server.timer = setTimeout(probe, server.delay);
  }
  function probeNow() {
    clearTimeout(server.timer);
    probe();
  }
  function probe() {
    if (!rawFetch) return;
    rawFetch("/api/server-info", { cache: "no-store" }).then(
      function () {
        serverBack();
      },
      function () {
        if (server.up) return;
        server.delay = Math.min(server.delay * 2, 15000);
        scheduleProbe();
      },
    );
  }
  function serverBack() {
    clearTimeout(server.timer);
    clearInterval(server.tick);
    hideBanner("net");
    serverState(true);
  }
  var CSRF_METHODS = { POST: 1, PUT: 1, PATCH: 1, DELETE: 1, GET: 1, HEAD: 1 };
  var APPROVE_KEY_STORE = "den.approveKey";
  (function takeApproveKey() {
    var m = /(?:^#|&)ak=([A-Za-z0-9_-]{43})(?:&|$)/.exec(location.hash || "");
    if (!m) return;
    try {
      localStorage.setItem(APPROVE_KEY_STORE, m[1]);
    } catch (e) {
      /* empty */
    }
    try {
      history.replaceState(
        history.state,
        "",
        location.pathname + location.search,
      );
    } catch (e) {
      location.hash = "";
    }
  })();
  function approveKey() {
    try {
      return localStorage.getItem(APPROVE_KEY_STORE);
    } catch (e) {
      return null;
    }
  }
  var csrf = { token: null, pending: null };
  function csrfToken(fresh) {
    if (fresh) csrf.token = null;
    if (csrf.token) return Promise.resolve(csrf.token);
    if (!csrf.pending)
      csrf.pending = rawFetch("/api/session?welcome=1", {
        cache: "no-store",
        credentials: "same-origin",
      })
        .then(function (r) {
          return r.ok ? r.json() : null;
        })
        .then(
          function (b) {
            csrf.pending = null;
            csrf.token = b && typeof b.csrf === "string" ? b.csrf : null;
            applyIdentity(b);
            signinBanner(b);
            viewMode(b);
            return csrf.token;
          },
          function () {
            csrf.pending = null;
            return null;
          },
        );
    return csrf.pending;
  }
  var VIEW = null;
  var VIEW_KEEP =
    '[role="tab"],[aria-haspopup],[aria-expanded],[aria-controls],' +
    '[data-nav],[data-visit],[data-den-view-ok],input[type="search"],' +
    '[role="combobox"],[role="searchbox"]';
  function viewLock(root) {
    if (!VIEW || !root || !root.querySelectorAll) return;
    var all = root.querySelectorAll(
      'button,input,select,textarea,[contenteditable="true"]',
    );
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (
        (nav && nav.contains(el)) ||
        el.closest("#den-banners") ||
        el.matches(VIEW_KEEP)
      )
        continue;
      if (el.isContentEditable) el.setAttribute("contenteditable", "false");
      else el.disabled = true;
      el.setAttribute("aria-disabled", "true");
      el.setAttribute("data-den-view-off", "");
      el.title = t("shell.view.off");
    }
  }
  function viewMode(b) {
    if (!b || !b.view || VIEW) return;
    VIEW = b.view;
    document.documentElement.setAttribute("data-den-view", "read-only");
    hideBanner("signin");
    showBanner("view", {
      title: t("shell.view.title"),
      text: t("shell.view.line", { agent: String(VIEW.agent || "") }),
    });
    apClose();
    var run = function () {
      viewLock(document);
      if (typeof MutationObserver === "undefined") return;
      new MutationObserver(function (list) {
        for (var i = 0; i < list.length; i++)
          for (var j = 0; j < list[i].addedNodes.length; j++) {
            var n = list[i].addedNodes[j];
            if (n.nodeType !== 1) continue;
            if (n.matches && n.matches("button,input,select,textarea"))
              viewLock(n.parentNode);
            else viewLock(n);
          }
      }).observe(document.body, { childList: true, subtree: true });
    };
    if (document.body) run();
    else document.addEventListener("DOMContentLoaded", run, { once: true });
  }
  function signinBanner(b) {
    if (b && b.signedIn === false && !b.actor && b.csrf == null)
      showBanner("signin", {
        text: t("shell.signin.line"),
        action: {
          label: t("shell.signin.btn"),
          run: function () {
            location.assign(
              "/signin?next=" +
                encodeURIComponent(
                  location.pathname + location.search + location.hash,
                ),
            );
          },
        },
      });
    else hideBanner("signin");
  }
  function isRequest(input) {
    return typeof Request !== "undefined" && input instanceof Request;
  }
  function methodOf(input, init) {
    var m = (init && init.method) || (isRequest(input) && input.method);
    return String(m || "GET").toUpperCase();
  }
  function withCsrf(input, init, token) {
    var headers = new Headers(
      (init && init.headers) || (isRequest(input) ? input.headers : undefined),
    );
    headers.set("X-Den-CSRF", token);
    var ak = approveKey();
    if (ak && !headers.has("X-Den-Approve-Key"))
      headers.set("X-Den-Approve-Key", ak);
    return Object.assign({}, init || {}, { headers: headers });
  }
  function csrfFetch(input, init) {
    var body = init && init.body;
    var again =
      !isRequest(input) &&
      (body == null ||
        typeof body === "string" ||
        (typeof FormData !== "undefined" && body instanceof FormData) ||
        (typeof URLSearchParams !== "undefined" &&
          body instanceof URLSearchParams) ||
        (typeof Blob !== "undefined" && body instanceof Blob));
    var send = function (token) {
      return rawFetch(input, token ? withCsrf(input, init, token) : init);
    };
    return csrfToken(false).then(function (token) {
      return send(token).then(function (r) {
        if (!again || !r || r.status !== 403) return r;
        return r
          .clone()
          .json()
          .then(
            function (b) {
              if (!b || b.code !== "csrf") return r;
              return csrfToken(true).then(function (fresh) {
                return fresh ? send(fresh) : r;
              });
            },
            function () {
              return r;
            },
          );
      });
    });
  }
  if (rawFetch && !window.fetch.__denShell) {
    var wrapped = function (input, init) {
      var sentDown = server.up ? -1 : server.downs;
      var p =
        CSRF_METHODS[methodOf(input, init)] && sameOrigin(input)
          ? csrfFetch(input, init)
          : rawFetch(input, init);
      if (!p || typeof p.then !== "function") return p;
      return p.then(
        function (r) {
          if (!server.up && sentDown === server.downs && sameOrigin(input))
            serverBack();
          if (r && r.status === 422 && !configBad && sameOrigin(input))
            r.clone()
              .json()
              .then(function (b) {
                if (b && b.code === "config_invalid") markConfigInvalid();
              })
              .catch(function () {});
          return r;
        },
        function (err) {
          if (err && err.name === "TypeError" && sameOrigin(input))
            serverUnreachable();
          throw err;
        },
      );
    };
    wrapped.__denShell = true;
    window.fetch = wrapped;
    if (window.denWrapEventSource) window.denWrapEventSource(csrfToken, sameOrigin);
    if (!apiOffPage) csrfToken(false);
  }

  var ap = {
    dlg: null,
    shown: null,
    later: {},
    answered: {},
    busy: false,
    css: null,
    polling: false,
  };
  function apCss() {
    if (ap.css) return ap.css;
    ap.css = new Promise(function (done) {
      if (document.querySelector('link[href="/persona-ui.css"]')) return done();
      var l = document.createElement("link");
      l.rel = "stylesheet";
      l.href = "/persona-ui.css";
      l.onload = l.onerror = function () {
        done();
      };
      document.head.appendChild(l);
    });
    return ap.css;
  }
  var kitTime = null;
  try {
    import("/kit/time.js")
      .then(function (m) {
        kitTime = m;
        m.upgradeTimes();
      })
      .catch(function () {});
  } catch (e) {
    /* empty */
  }
  function localTime(iso) {
    if (kitTime) return kitTime.formatTime(iso, { style: "time" });
    var d = new Date(iso);
    if (isNaN(d)) return "";
    var root = document.documentElement;
    try {
      return d.toLocaleTimeString(root.lang || undefined, {
        hour: "numeric",
        minute: "2-digit",
        timeZone: root.getAttribute("data-den-tz") || undefined,
      });
    } catch (e) {
      return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    }
  }

  function apWhat(a) {
    var p = a.params || {};
    var key =
      "ap.do." +
      a.action +
      (p.folder && a.action === "service_try" ? ".worktree" : "") +
      (p.newText ? ".text" : "") +
      (p.isNew
        ? ".new"
        : p.activates
          ? ".activates"
          : p.inProject
            ? ".project"
            : p.loosens
              ? ".loosens"
              : p.clears
                ? ".clear"
                : "");
    var s = t(key, p);
    if (s !== key) return s;
    s = String(a.summary || a.what || a.action);
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  window.denApWhat = apWhat;
  function apDoneWords(a, res) {
    var out = [t("ap.done", { what: apWhat(a) })];
    if (res && res.following && res.following.length)
      out.push(t("ap.res.following", { list: res.following.join(", ") }));
    if (res && res.ownMode && res.ownMode.length)
      out.push(
        t("ap.res.own", {
          list: res.ownMode
            .map(function (o) {
              return t("ap.own.item", { agent: o.agent, mode: o.mode });
            })
            .join(", "),
        }),
      );
    return out.join(" ");
  }
  var kitDialog = null;
  function kitDlg() {
    if (!kitDialog)
      kitDialog = Promise.all([import("/kit/dialog.js"), import("/page-kit/ui/dialog-den.js")]).then(function (r) {
        r[1].useDenWords();
        return r[0];
      });
    return kitDialog;
  }
  function frameOf(m, spec, onLater) {
    return m.mountDialog(m.dialogHtml(Object.assign({ kind: "panel", size: "md" }, spec)), {
      show: false,
      remove: false, onTop: true,
      onClose: function (v) {
        if (v === "close" || v === "cancel") onLater();
      },
    });
  }
  function apDialog(m) {
    if (ap.dlg) return ap.dlg;
    ap.frame = frameOf(
      m,
      {
        id: "den-ap-dlg",
        className: "den-ap-dlg dk-bottom",
        title: "",
        body:
          '<p class="help den-ap-who" id="den-ap-who" hidden></p>' +
          '<p class="den-ap-what" id="den-ap-what"></p>' +
          '<p class="help" id="den-ap-note" hidden></p>' +
          '<div class="den-ap-own" id="den-ap-own" hidden>' +
          '<p class="help" id="den-ap-own-h"></p>' +
          '<ul class="den-ap-own-list" id="den-ap-own-list"></ul>' +
          '<label class="den-ap-follow" id="den-ap-follow-row">' +
          '<input type="checkbox" id="den-ap-follow"> ' +
          '<span id="den-ap-follow-l"></span></label>' +
          "</div>" +
          '<button type="button" class="den-btn" id="den-ap-review" aria-expanded="false" aria-controls="den-ap-det"></button>' +
          '<pre class="den-ap-det" id="den-ap-det" hidden></pre>' +
          '<ul class="den-ap-own-list" id="den-ap-lines"></ul>' +
          '<p class="help" id="den-ap-waits"></p>' +
          '<p class="err" id="den-ap-err" role="alert" hidden></p>',
        start: '<span class="help" id="den-ap-more"></span>',
        actions: [
          { label: "", type: "button", attrs: { id: "den-ap-later" } },
          { label: "", type: "button", attrs: { id: "den-ap-deny" } },
          {
            label: "",
            type: "button",
            kind: "primary",
            attrs: { id: "den-ap-allow" },
          },
        ],
      },
      function () {
        if (ap.shown) apLater();
      },
    );
    var d = ap.frame.dialog;
    var $ = function (id) {
      return d.querySelector("#" + id);
    };
    $("den-ap-review").addEventListener("click", function () {
      var det = $("den-ap-det");
      det.hidden = !det.hidden;
      $("den-ap-review").textContent = t(det.hidden ? "ap.review" : "ap.hide");
      $("den-ap-review").setAttribute("aria-expanded", String(!det.hidden));
    });
    $("den-ap-later").addEventListener("click", function () {
      apLater();
    });
    $("den-ap-deny").addEventListener("click", function () {
      apDecide("deny");
    });
    $("den-ap-allow").addEventListener("click", function () {
      apDecide("allow");
    });
    ap.dlg = d;
    return d;
  }
  window.denApOpen = function (id) {
    delete ap.later[id];
    ap.want = id;
    apPoll();
  };
  function apLater() {
    if (ap.shown) ap.later[ap.shown.id] = 1;
    apClose();
  }
  function apClose() {
    ap.shown = null;
    if (ap.dlg && ap.dlg.open) ap.dlg.close("done");
  }
  function apShow(a, more) {
    kitDlg().then(function (m) {
      apFill(m, a, more);
    });
  }
  function apFill(m, a, more) {
    var d = apDialog(m);
    var $ = function (id) {
      return d.querySelector("#" + id);
    };
    var same = ap.shown && ap.shown.id === a.id;
    ap.shown = a;
    $("den-ap-dlg-h").textContent = t("ap.title", {
      agent: a.agent ? t("ap.agent", { name: a.agent }) : t("ap.noAgent"),
    });
    $("den-ap-who").hidden = !!a.agent;
    $("den-ap-who").textContent = a.agent ? "" : t("ap.noAgentWarn");
    $("den-ap-what").textContent = apWhat(a);
    var note = $("den-ap-note");
    note.hidden = !a.note;
    note.textContent = a.note ? t("ap.says") + " “" + a.note + "”" : "";
    var wt = a.action === "service_try" && !!(a.params || {}).folder;
    var lines = apDetailLines(a);
    $("den-ap-det").textContent = (wt ? lines.slice(0, 3) : lines).join("\n");
    if (!wt) import("/card-lines.js").then(function (m) { if (ap.shown === a) m.fillCardLines($("den-ap-det"), a, apDetailLines); }).catch(function () {});
    var own = a.ownMode || [];
    $("den-ap-own").hidden = !own.length;
    $("den-ap-own-h").textContent = own.length ? t("ap.own.h") : "";
    var ol = $("den-ap-own-list");
    ol.textContent = "";
    own.forEach(function (o) {
      var li = document.createElement("li");
      li.textContent = t("ap.own.item", { agent: o.agent, mode: o.mode });
      ol.appendChild(li);
    });
    var ul = $("den-ap-lines");
    ul.textContent = "";
    ul.hidden = !wt;
    (wt ? lines.slice(3, -1) : []).forEach(function (l) {
      ul.appendChild(document.createElement("li")).textContent = l;
    });
    $("den-ap-review").hidden = wt;
    $("den-ap-follow-row").hidden = (a.choices || []).indexOf("follow") < 0;
    $("den-ap-follow-l").textContent = t("ap.own.follow");
    if (!same) $("den-ap-follow").checked = false;
    $("den-ap-waits").textContent = (wt ? lines[lines.length - 1] + " " : "") + t("ap.waits", {
      time: localTime(a.expiresAt),
    });
    var moreEl = $("den-ap-more");
    if (moreEl) moreEl.textContent = more ? t("ap.more", { n: more }) : "";
    $("den-ap-later").textContent = t("ap.later");
    $("den-ap-deny").textContent = t("ap.deny");
    $("den-ap-allow").textContent = t("ap.allow");
    if (!same) {
      $("den-ap-det").hidden = !wt;
      $("den-ap-review").textContent = t("ap.review");
      $("den-ap-review").setAttribute("aria-expanded", "false");
      $("den-ap-err").hidden = true;
    }
    if (!d.open)
      apCss().then(function () {
        if (ap.shown && ap.shown.id === a.id && !d.open) ap.frame.show();
      });
  }
  function apError(msg) {
    var e = ap.dlg.querySelector("#den-ap-err");
    e.textContent = msg;
    e.hidden = false;
  }
  function apDecide(decision) {
    var a = ap.shown;
    if (!a || ap.busy) return;
    ap.busy = true;
    var btns = ap.dlg.querySelectorAll("button");
    for (var i = 0; i < btns.length; i++) btns[i].disabled = true;
    var pressed = ap.dlg.querySelector(
      decision === "allow" ? "#den-ap-allow" : "#den-ap-deny",
    );
    var releaseDots =
      window.denShell && window.denShell.holdDots
        ? window.denShell.holdDots(pressed)
        : function () {};
    var follow =
      decision === "allow" &&
      (a.choices || []).indexOf("follow") >= 0 &&
      ap.dlg.querySelector("#den-ap-follow").checked;
    fetch("/api/approvals/" + encodeURIComponent(a.id) + "/decide", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        follow
          ? { decision: decision, choices: { follow: true } }
          : { decision: decision },
      ),
    })
      .then(function (r) {
        return r.json().then(
          function (b) {
            return { ok: r.ok, b: b || {} };
          },
          function () {
            return { ok: false, b: {} };
          },
        );
      })
      .then(
        function (x) {
          if (!x.ok) {
            apError(x.b.error || t("ap.failed", { error: x.b.code || "?" }));
            return;
          }
          ap.answered[a.id] = 1;
          var res = x.b.result;
          if (decision === "allow" && res && res.ok === false)
            toast(t("ap.failed", { error: res.error || "?" }));
          else if (decision === "allow" && res && res.restarting) {
            apClose();
            import("/updates/ui/restart-den.js").then(function (m) {
              m.restartDen({ post: false, port: res.port });
            });
            return;
          } else if (
            decision === "allow" &&
            res &&
            res.connect === true &&
            a.action === "hub_connect"
          ) {
            toast(t("ap.hubSwitchSignin", { url: res.url || "" }));
            window.denShell
              .busyAction(
                "connect",
                function (headers) {
                  return api(
                    "POST",
                    "/api/hub/connect",
                    { switch: true },
                    { headers },
                  );
                },
                {
                  button: pressed,
                  onDone: function (r) {
                    location.assign(r.location);
                  },
                  onFail: function (e) {
                    apClose();
                    toast(t("ap.failed", { error: (e && e.message) || "?" }));
                  },
                },
              )
              .catch(function (e) {
                apClose();
                toast(t("ap.failed", { error: (e && e.message) || "?" }));
              });
            return;
          } else if (decision === "allow") toast(apDoneWords(a, res));
          if (decision === "allow" && res && res.ok !== false)
            window.dispatchEvent(
              new CustomEvent("den:approval-done", {
                detail: { id: a.id, action: a.action, result: res },
              }),
            );
          apClose();
          apPoll();
        },
        function (e) {
          apError(String((e && e.message) || e));
        },
      )
      .then(function () {
        return releaseDots();
      })
      .then(function () {
        ap.busy = false;
        for (var j = 0; j < btns.length; j++) btns[j].disabled = false;
      });
  }
  function apList(fresh) {
    var ak = approveKey();
    if (!ak)
      return rawFetch("/api/approvals?count=1", {
        cache: "no-store",
        credentials: "same-origin",
      }).then(function (r) {
        return r.ok
          ? r.json().then(function (b) {
              return { code: "signin_to_approve", waiting: b && b.waiting };
            })
          : null;
      });
    return csrfToken(fresh).then(function (token) {
      var h = { "X-Den-Approve-Key": ak };
      if (token) h["X-Den-CSRF"] = token;
      return rawFetch("/api/approvals", {
        cache: "no-store",
        credentials: "same-origin",
        headers: h,
      }).then(function (r) {
        return r.json().then(
          function (b) {
            if (!fresh && r.status === 403 && b && b.code === "csrf")
              return apList(true);
            return b;
          },
          function () {
            return null;
          },
        );
      });
    });
  }
  function apSignin(b) {
    if (b && b.code === "signin_to_approve" && b.waiting > 0)
      showBanner("approvals", {
        title: t("ap.signin.title"),
        text: t("ap.signin"),
        action: {
          label: t("ap.signin.btn"),
          run: function () {
            location.assign(
              "/signin?again=1&next=" +
                encodeURIComponent(
                  location.pathname + location.search + location.hash,
                ),
            );
          },
        },
      });
    else hideBanner("approvals");
  }
  window.addEventListener("den:approvals-poll", function () {
    apPoll();
  });
  function apPoll() {
    if (VIEW) return;
    if (document.hidden || ap.busy || ap.polling) return;
    ap.polling = true;
    apList(false).then(
      function (b) {
        ap.polling = false;
        apSignin(b);
        var list = (b && b.ok && b.pending) || [];
        var open = list.filter(function (a) {
          return !ap.later[a.id] && !ap.answered[a.id];
        });
        if (!open.length) return apClose();
        var want = ap.want;
        ap.want = null;
        var cur =
          open.filter(function (a) {
            return a.id === want;
          })[0] ||
          (ap.shown &&
            open.filter(function (a) {
              return a.id === ap.shown.id;
            })[0]) ||
          open[0];
        apShow(cur, open.length - 1);
      },
      function () {
        ap.polling = false;
      },
    );
  }
  var pr = { dlg: null, shown: null, later: {}, polling: false, off: false };
  function prDialog(m) {
    if (pr.dlg) return pr.dlg;
    pr.frame = frameOf(
      m,
      {
        id: "den-pair-dlg",
        className: "den-ap-dlg",
        title: "",
        body:
          '<p class="den-ap-what" id="den-pair-what"></p>' +
          '<p class="help" id="den-pair-from"></p>' +
          '<p class="help" id="den-pair-when"></p>' +
          '<p class="help den-ap-who" id="den-pair-unexpected"></p>' +
          '<label for="den-pair-code-in" id="den-pair-code-label" style="display:block;font-weight:600;margin-top:8px"></label>' +
          '<div id="den-pair-code-wrap" style="margin-top:4px">' +
          pr.parts.codeHtml() +
          "</div>" +
          '<p class="help" id="den-pair-help"></p>' +
          '<p class="err" id="den-pair-err" role="alert" hidden></p>',
        actions: [
          { label: "", type: "button", attrs: { id: "den-pair-later" } },
          { label: "", type: "button", attrs: { id: "den-pair-deny" } },
          {
            label: "",
            type: "button",
            kind: "primary",
            attrs: { id: "den-pair-allow", disabled: true },
          },
        ],
      },
      function () {
        if (pr.shown) pr.later[pr.shown.ref] = true;
        pr.shown = null;
      },
    );
    var d = pr.frame.dialog;
    var input = d.querySelector("#den-pair-code-in");
    var wrap = d.querySelector("#den-pair-code-wrap");
    var allow = d.querySelector("#den-pair-allow");
    pr.ci = pr.parts.wireCode(wrap, allow, t);
    var sync = function () {
      allow.disabled = pr.parts.typed(input.value).length !== 6;
    };
    input.addEventListener("input", sync);
    var later = function () {
      if (pr.shown) pr.later[pr.shown.ref] = true;
      pr.shown = null;
      if (d.open) d.close("done");
    };
    d.querySelector("#den-pair-later").addEventListener("click", later);
    var decide = function (verb) {
      var w = pr.shown;
      if (!w) return;
      var err = d.querySelector("#den-pair-err");
      var body =
        verb === "approve"
          ? { ref: w.ref, code: pr.parts.typed(input.value) }
          : { ref: w.ref };
      var release = window.denShell.holdDots(
        d.querySelector(
          verb === "approve" ? "#den-pair-allow" : "#den-pair-deny",
        ),
      );
      api("POST", "/api/web/" + verb, body)
        .then(
          function (x) {
            release();
            return x;
          },
          function (e) {
            release();
            throw e;
          },
        )
        .then(
          function () {
            pr.shown = null;
            if (d.open) d.close("done");
            if (verb === "approve") toast(t("pair.allowed"));
          },
          function (e) {
            var gone = pr.parts.gone(e && e.code, t);
            err.textContent =
              gone || pr.parts.why(e && e.code, t) || (e && e.message) || String(e);
            err.hidden = false;
            if (gone) {
              allow.hidden = true;
              wrap.hidden = true;
              d.querySelector("#den-pair-code-label").hidden = true;
              d.querySelector("#den-pair-deny").hidden = true;
              d.querySelector("#den-pair-later").textContent = t("pair.close");
            } else if (verb === "approve") {
              pr.ci.clear();
            }
          },
        );
    };
    d.querySelector("#den-pair-deny").addEventListener("click", function () {
      decide("deny");
    });
    allow.addEventListener("click", function () {
      decide("approve");
    });
    input.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      if (!allow.disabled && !allow.hidden) decide("approve");
    });
    pr.dlg = d;
    return d;
  }
  function prLoad() {
    if (!pr.load)
      pr.load = import("/page-frame/ui/pair-parts.js")
        .catch(function () {
          return import("/page-frame/ui/pair-plain.js");
        })
        .then(
          function (m) {
            pr.parts = m;
          },
          function (e) {
            pr.load = null;
            throw e;
          },
        );
    return pr.load;
  }
  function prShow(w) {
    pr.shown = w;
    kitDlg().then(function (m) {
      if (pr.shown === w) prFill(m, w);
    });
  }
  function prFill(m, w) {
    var d = prDialog(m);
    var $ = function (id) {
      return d.querySelector("#" + id);
    };
    pr.shown = w;
    $("den-pair-dlg-h").textContent = t("pair.title");
    $("den-pair-what").textContent = t("pair.what", {
      device: w.device || t("pair.aDevice"),
      client: /^(127\.|::1$|::ffff:127\.)/.test(String(w.client || ""))
        ? t("pair.local")
        : w.client || "",
    });
    var time = localTime(w.createdAt) || "";
    $("den-pair-from").textContent = t(pr.parts.fromKey(w), {
      name: w.clientName,
      client: w.client,
      host: w.host || location.host,
      time: time,
    });
    $("den-pair-unexpected").textContent = t("pair.unexpected");
    $("den-pair-when").textContent = pr.parts.when(w, t, localTime);
    $("den-pair-code-label").textContent = t("pair.codeLabel");
    $("den-pair-code-label").hidden = false;
    $("den-pair-code-in").value = "";
    $("den-pair-code-in").dispatchEvent(new Event("input", { bubbles: true }));
    $("den-pair-code-wrap").hidden = false;
    $("den-pair-help").textContent = t("pair.help");
    $("den-pair-err").hidden = true;
    $("den-pair-later").textContent = t("ap.later");
    $("den-pair-deny").textContent = t("ap.deny");
    $("den-pair-allow").textContent = t("pair.allow");
    $("den-pair-deny").hidden = false;
    $("den-pair-allow").hidden = false;
    $("den-pair-allow").disabled = true;
    if (!d.open) pr.frame.show();
    $("den-pair-deny").focus();
  }
  function prPoll() {
    if (document.hidden || pr.polling || pr.off) return;
    if (ap.dlg && ap.dlg.open) return;
    pr.polling = true;
    window.denTokenGet(csrfToken, rawFetch, "/api/web/waiting", {
      cache: "no-store",
      credentials: "same-origin",
      signal:
        typeof AbortSignal !== "undefined" && AbortSignal.timeout
          ? AbortSignal.timeout(20000)
          : undefined,
    })
      .then(function (r) {
        if (r.status === 401 || r.status === 403) pr.off = true;
        return r.ok ? r.json() : null;
      })
      .then(
        function (b) {
          pr.polling = false;
          var own = "";
          try {
            own = sessionStorage.getItem("den-pair-mine") || "";
          } catch (e) {
            /* empty */
          }
          var now = Date.now();
          var list = ((b && b.waiting) || []).filter(function (w) {
            return (
              w &&
              w.ref &&
              w.ref !== own &&
              !pr.later[w.ref] &&
              !(w.expiresAt && Date.parse(w.expiresAt) <= now)
            );
          });
          if (!list.length) {
            pr.shown = null;
            if (pr.dlg && pr.dlg.open) pr.dlg.close("done");
            return;
          }
          var same =
            pr.shown &&
            list.filter(function (w) {
              return w.ref === pr.shown.ref;
            })[0];
          if (same) {
            if (pr.dlg)
              pr.dlg.querySelector("#den-pair-when").textContent = pr.parts.when(same, t, localTime);
            return;
          }
          prLoad().then(function () {
            prShow(list[0]);
          });
        },
        function () {
          pr.polling = false;
        },
      );
  }
  if (!apiOffPage && !configBad && rawFetch) {
    setInterval(apPoll, 3000);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) apPoll();
    });
    setTimeout(apPoll, 300);
    setInterval(prPoll, 3000);
    setTimeout(prPoll, 600);
  }

  function setLanguage(l) {
    if (l === lang) return Promise.resolve(false);
    // busy-ok: picked from a menu that has closed; the page reloads in it
    return api("POST", "/api/settings", { language: l }).then(function () {
      location.reload();
      return true;
    });
  }
  (function () {
    var label = page === SETTINGS.id ? SETTINGS.label : null;
    NAV.forEach(function (n) {
      if (n.id === page) label = n.label;
    });
    var title = String(document.title || "");
    var at = title.lastIndexOf(" · ");
    if (label && at >= 0)
      document.title = title.slice(0, at) + " · " + t(label);
  })();

  (function () {
    if (
      page === "agents" ||
      page === "terminal" ||
      typeof rawFetch !== "function"
    )
      return;
    function paintNewAgent(none) {
      var a = document.getElementById("den-new-agent"), next = document.getElementById("den-status");
      if (a && !none) a.remove();
      else if (!a && none && next) next.insertAdjacentHTML("beforebegin", '<a class="den-btn sm' + (page === "server-agent" ? "" : " primary") + '" id="den-new-agent" style="white-space:nowrap" href="/agents?start=1">' + esc(t("ag.new")) + "</a>");
    }
    function poll() {
      if (configInvalid()) return;
      if (document.hidden) return void setTimeout(poll, 15000);
      rawFetch("/api/sessions/helpers", {
        cache: "no-store",
        credentials: "same-origin",
      })
        .then(function (r) {
          return r.ok ? r.json() : null;
        })
        .then(
          function (b) {
            var n = b && typeof b.running === "number" ? b.running : 0;
            if (n !== state.helpersRunning) setState({ helpersRunning: n });
            var w = b && typeof b.needs === "number" ? b.needs : 0;
            if (w !== state.agentsNeedYou) setState({ agentsNeedYou: w });
            paintNewAgent(!!b && b.agents === 0);
          },
          function () {},
        )
        .then(function () {
          setTimeout(poll, 15000);
        });
    }
    setTimeout(poll, 1500);
  })();
  import("/coach/ui/coach-count.js").then(function (m) { m.mountCoachCount(configInvalid); }, function () {});

  (function () {
    if (typeof rawFetch !== "function") return;
    var last = "";
    function poll() {
      if (configInvalid()) return;
      if (document.hidden) return void setTimeout(poll, 60000);
      rawFetch("/api/hub?rail=1", {
        cache: "no-store",
        credentials: "same-origin",
      })
        .then(function (r) {
          return r.ok ? r.json() : null;
        })
        .then(
          function (b) {
            var h =
              b && b.configured
                ? {
                    configured: true,
                    state: b.state,
                    url: b.url,
                    team: b.team,
                    teamUrl: b.teamUrl,
                    unread: b.unread,
                    login: b.login,
                    name: b.name,
                  }
                : null;
            var k = JSON.stringify(h);
            if (k !== last) {
              last = k;
              setState({ hub: h });
              try {
                window.dispatchEvent(new CustomEvent("den:hub", { detail: h }));
              } catch (e) {
                /* empty */
              }
            }
          },
          function () {},
        )
        .then(function () {
          setTimeout(poll, 60000);
        });
    }
    setTimeout(poll, 800);
  })();

  function reportButton(inFoot, inTop) {
    if (state.reportOff) return "";
    return DUI.reportButtonHtml({ inFoot: inFoot, inTop: inTop, lang: lang });
  }
  var busyMod = null;
  function preHold(b) {
    var own = b.getAttribute("aria-disabled") !== "true";
    b.setAttribute("aria-busy", "true");
    b.setAttribute("aria-disabled", "true");
    return own;
  }
  window.addEventListener(
    "click",
    function (e) {
      for (var n = e.target; n && n.getAttribute; n = n.parentNode)
        if (
          n.getAttribute("aria-busy") === "true" &&
          n.getAttribute("aria-disabled") === "true"
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
    },
    true,
  );
  function loadBusy() {
    if (!busyMod)
      busyMod = import("/page-kit/ui/busy-den.js").catch(function (err) {
        busyMod = null;
        throw err;
      });
    return busyMod;
  }
  function warmBusy() {
    loadBusy().catch(function () {
      /* empty */
    });
  }
  if (typeof window.requestIdleCallback === "function")
    window.requestIdleCallback(warmBusy, { timeout: 1500 });
  else setTimeout(warmBusy, 500);

  function reportFoot() {
    var b = reportButton();
    return b ? '<div class="den-rb-foot">' + b + "</div>" : "";
  }
  document.addEventListener("click", function (e) {
    var b =
      e.target && e.target.closest
        ? e.target.closest("[data-den-report]")
        : null;
    if (!b) return;
    e.preventDefault();
    openReport();
  });

  function openReport(opts) {
    if (state.reportOff) return Promise.resolve(null);
    return import("/reports/ui/report-den.js").then(function (m) {
      return m.openReport(opts || {});
    });
  }
  if (typeof MutationObserver === "function")
    import("/reports/ui/report-inject.js")
      .then(function (m) {
        m.startReportInjector({
          button: reportButton,
          off: function () {
            return !!state.reportOff;
          },
        });
      })
      .catch(function () {
        /* empty */
      });
  registerCommand({
    id: "report",
    label: function () {
      return t("fb.palette");
    },
    keywords: ["report", "feedback", "bug", "issue"],
    run: function () {
      openReport();
    },
  });
  function openMyReports() {
    if (state.reportOff) return Promise.resolve(null);
    return import("/reports/ui/report-den.js").then(function (m) {
      return m.openMyReports();
    });
  }
  registerCommand({
    id: "my-reports",
    label: function () {
      return t("fb.mine");
    },
    keywords: ["my reports", "reports", "drafts", "feedback", "replies"],
    run: function () {
      openMyReports();
    },
  });

  window.denShell = {
    hub: function () {
      return state.hub;
    },
    report: openReport,
    myReports: openMyReports,
    reportButton: reportButton,
    reportFoot: reportFoot,
    busyAction: function (name, run, opts) {
      var b = opts && opts.button;
      var own = b ? preHold(b) : false;
      return loadBusy().then(
        function (m) {
          return m.busyAction(name, run, opts);
        },
        function (err) {
          if (b) {
            b.removeAttribute("aria-busy");
            if (own) b.removeAttribute("aria-disabled");
          }
          throw err;
        },
      );
    },
    holdDots: function (button) {
      if (!button) return function () {};
      var own = preHold(button);
      var held = loadBusy()
        .then(function (m) {
          m.holdDots(button, true);
          return m;
        })
        .catch(function (err) {
          console.error("holdDots", err);
          return null;
        });
      return function () {
        return held.then(function (m) {
          if (m) m.holdDots(button, false);
          else {
            button.removeAttribute("aria-busy");
            if (own) button.removeAttribute("aria-disabled");
          }
        });
      };
    },
    holdRow: function (row) {
      if (!row) return function () {};
      row.setAttribute("aria-busy", "true");
      var held = loadBusy()
        .then(function (m) {
          m.holdRow(row, true);
          return m;
        })
        .catch(function (err) {
          console.error("holdRow", err);
          return null;
        });
      return function () {
        return held.then(function (m) {
          if (m) m.holdRow(row, false);
          else row.removeAttribute("aria-busy");
        });
      };
    },
    setRailLit: function (id) {
      var next = id || page;
      if (next === railLit) return;
      railLit = next;
      renderRail();
    },
    registerGroup: registerGroup,
    registerNav: registerNav,
    addMessages: function (l, msgs) {
      MESSAGES[l] = Object.assign({}, MESSAGES[l] || {}, msgs || {});
      renderRail(true);
    },
    t: t,
    tr: tr,
    localize: localize,
    lang: function () {
      return lang;
    },
    languages: function () {
      return LANGUAGES.slice();
    },
    setLanguage: setLanguage,
    formatNumber: num,
    setState: setState,
    getState: function () {
      return state;
    },
    pin: pin,
    unpin: unpin,
    isPinned: isPinned,
    projectColour: function (slug) {
      return Object.prototype.hasOwnProperty.call(projectColourMap, slug)
        ? projectColourMap[slug]
        : null;
    },
    toast: toast,
    toastAction: toastAction,
    api: api,
    errorToast: errorToast,
    showBanner: showBanner,
    hideBanner: hideBanner,
    setEngine: setEngine,
    serverUp: function () {
      return server.up;
    },
    configInvalid: configInvalid,
    apiOff: apiOff,
    setFavicon: setFavicon,
    setOrg: setOrg,
    setOrgs: setOrgs,
    setWorkspaces: setWorkspaces,
    workspaceNames: workspaceNames,
    hubLink: hubLink,
    syncEnv: syncEnv,
    syncPinToggles: pinToggles,
    registerCommand: registerCommand,
    unregisterCommand: unregisterCommand,
    commands: commands,
    openMenu: openMenu,
    topLayer: { show: topShow, hide: topHide },
    setServicePanel: setServicePanel,
    openServicePanel: function (id, opener) {
      if (servicePanel) servicePanel.open(id, opener);
    },
    closeMenu: function () {
      closeMenu(false);
    },
    groups: function () {
      return GROUPS.slice().sort(byOrder);
    },
    nav: function () {
      return NAV.slice();
    },
    pages: function () {
      return NAV.map(function (n) {
        return { id: n.id, href: n.href };
      }).concat([{ id: SETTINGS.id, href: SETTINGS.href }]);
    },
    orderedNav: orderedNav,
    setNavPrefs: setNavPrefs,
    setPins: setPins,
    setCollapsed: setCollapsed,
    setDock: setDock,
    runs: runsApi,
    pageHeader: pageHeader,
    wireTabs: wireTabs,
    registerSettingsCategory: registerSettingsCategory,
    registerSetting: registerSetting,
    settings: function () {
      return SETTING_ROWS.slice();
    },
    settingsCategories: function () {
      return SETTING_CATS.slice().sort(byOrder);
    },
    accountWho: function () {
      return accountModel();
    },
    openAccount: openAccount,
    openSettings: openSettings,
  };

  document.addEventListener(
    "click",
    function (e) {
      var a =
        e.target &&
        e.target.closest &&
        e.target.closest(".dn a[data-acct-open], .dn a[data-settings-open]");
      if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey)
        return;
      var to = a.hasAttribute("data-acct-open") ? "account" : "settings";
      var from = to === "account" ? "settings" : "account";
      if (!a.closest(".dn").querySelector || !document.querySelector("dialog#dn-" + from + "[open]"))
        return;
      e.preventDefault();
      e.stopPropagation();
      var href = a.getAttribute("href") || "";
      var at = href.indexOf("?") >= 0 ? href.slice(href.indexOf("?")) : "";
      var u = new URL(location.href);
      u.searchParams.delete(from);
      if (from === "settings") u.searchParams.delete("project");
      u.searchParams.set(to, new URLSearchParams(at).get(to) || (to === "account" ? "profile" : "general"));
      u.hash = "";
      location.assign(u.pathname + u.search);
    },
    true,
  );
  var settingsMod = null;
  function openSettings(pane, opener) {
    settingsMod =
      settingsMod ||
      import("/settings/ui/settings-popup.js").catch(function (err) {
        settingsMod = null;
        throw err;
      });
    return settingsMod.then(function (m) {
      return m.openSettings(pane || null, opener || null);
    });
  }
  document.addEventListener(
    "click",
    function (e) {
      if (settingsMod) return;
      var a =
        e.target &&
        e.target.closest &&
        e.target.closest('a[data-nav="settings"], a[data-settings-open]');
      if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey)
        return;
      if (a.closest(".dn")) return;
      e.preventDefault();
      var href = a.getAttribute("href") || "";
      var at = href.indexOf("?") >= 0 ? href.slice(href.indexOf("?")) : "";
      openSettings(new URLSearchParams(at).get("settings") || "general", a);
    },
    true,
  );
  (function () {
    var q = new URLSearchParams(location.search);
    if (!q.has("settings") || q.has("account")) return;
    var want = q.get("settings");
    Promise.all([
      import("/settings/ui/account-rows.js"),
      import("/settings/ui/settings-registry.js"),
    ])
      .then(function (mods) {
        var m = mods[0];
        var api = window.denShell;
        if (api) mods[1].registerDenSettings(api);
        var cats = (api && api.settingsCategories && api.settingsCategories()) || [];
        var isCat = cats.some(function (c) {
          return c.id === want;
        });
        var pane =
          m.movedCategory(want) ||
          (isCat
            ? null
            : m.accountPaneFor(want, (api && api.settings && api.settings()) || []));
        if (!pane) return openSettings(want);
        var u = new URL(location.href);
        u.searchParams.delete("settings");
        u.searchParams.set("account", pane);
        history.replaceState(history.state, "", u.pathname + u.search + u.hash);
        return openAccount(pane);
      })
      .catch(function () {
        openSettings(want);
      });
  })();
  var accountMod = null;
  function openAccount(pane, opener) {
    accountMod =
      accountMod ||
      import("/settings/ui/account-popup.js").catch(function (err) {
        accountMod = null;
        throw err;
      });
    return accountMod.then(function (m) {
      return m.openAccount(pane || null, opener || null);
    });
  }
  document.addEventListener(
    "click",
    function (e) {
      if (accountMod) return;
      var a =
        e.target &&
        e.target.closest &&
        e.target.closest("#den-ident, a[data-acct-open]");
      if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey)
        return;
      e.preventDefault();
      var href = a.getAttribute("href") || "";
      var at = href.indexOf("?") >= 0 ? href.slice(href.indexOf("?")) : "";
      openAccount(new URLSearchParams(at).get("account"), a);
    },
    true,
  );
  (function () {
    var q = new URLSearchParams(location.search);
    if (q.has("account")) openAccount(q.get("account"));
  })();

  var queued = Array.isArray(window.denShellQueue) ? window.denShellQueue : [];
  function runQueued(fn) {
    if (typeof fn !== "function") return;
    try {
      fn(window.denShell);
    } catch (err) {
      warn("a denShellQueue function threw: " + (err && err.message));
    }
  }
  window.denShellQueue = {
    push: function () {
      for (var i = 0; i < arguments.length; i++) runQueued(arguments[i]);
      return 0;
    },
    length: 0,
  };
  queued.forEach(runQueued);
  try {
    window.dispatchEvent(
      new CustomEvent("den-shell:ready", { detail: window.denShell }),
    );
  } catch (e) {
    /* empty */
  }
  settled = true;
  checkOrphansSoon();

  if (typeof fetch === "function" && !apiOff())
    fetch("/api/settings")
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (s) {
        if (s && s.feedback_enabled === false) setState({ reportOff: true });
        if (s && s.features) setState({ features: s.features });
        if (!s || !s.shell) return;
        setState({
          pinList: pinTuples(s.shell.pins),
          pinsLoaded: true,
          collapsed: kept("collapsed", s.shell.collapsed === true),
          hidden: kept("hidden", Array.isArray(s.shell.hidden) ? s.shell.hidden : []),
          order: kept("order", Array.isArray(s.shell.order) ? s.shell.order : []),
          folded: kept("folded", Array.isArray(s.shell.folded) ? s.shell.folded : []),
          dock: kept("dock", s.shell.dock === true),
          dockHeight: kept("dockHeight", typeof s.shell.dockHeight === "number" ? s.shell.dockHeight : 0),
        });
        remember();
        dockFromPrefs();
      })
      .catch(function () {});

  if (typeof fetch === "function" && !configInvalid())
    fetch("/api/edge?probe=1")
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (e) {
        if (!e) return;
        setState({ edge: e.configured === true });
        remember();
      })
      .catch(function () {});

  var style = document.createElement("style");
  style.id = "den-shell-styles";
  style.textContent = [
    ".den-pop { position: fixed; z-index: 45; background: var(--raised); border: 1px solid var(--border-strong);",
    "  border-radius: 10px; box-shadow: var(--shadow); padding: 6px; min-width: 220px;",
    "  max-height: calc(100vh - 72px); overflow-y: auto; box-sizing: border-box;",
    "  font: 14px/1.45 var(--sans); color: var(--text); }",
    ".den-pop:focus { outline: none; }",
    ".den-toplayer { position: fixed !important; margin: 0 !important;",
    "  right: auto !important; bottom: auto !important; z-index: 1000; overflow-y: auto;",
    "  color: var(--text); }",
    "dialog:modal:not(.den-pop):not(.den-toplayer) { margin: auto; }",
    "dialog.den-pop { margin: 0; inset: auto; max-width: none; }",
    "dialog.den-pop::backdrop { background: transparent; }",
    ".den-pop :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }",
    ".den-pop .den-ml { font: 11px var(--mono); color: var(--faint); text-transform: uppercase;",
    "  letter-spacing: .07em; padding: 6px 8px 2px; }",
    ".den-pop .den-mi { display: flex; width: 100%; align-items: center; gap: 8px; background: none;",
    "  border: 0; padding: 6px 8px; border-radius: 6px; cursor: pointer; text-align: left;",
    "  font: inherit; color: inherit; text-decoration: none; box-sizing: border-box; }",
    ".den-pop .den-mi:hover, .den-pop .den-mi:focus { background: var(--sunken); }",
    "@supports (color: light-dark(currentColor, currentColor)) {",
    "  .den-pop { --den-mi-hl: light-dark(var(--sunken), color-mix(in srgb, var(--text) 12%, var(--raised)));",
    "    --den-mi-hl-bad: light-dark(var(--bad), color-mix(in srgb, var(--bad) 80%, var(--text))); }",
    "  .den-pop .den-mi:hover, .den-pop .den-mi:focus { background: var(--den-mi-hl); --bad: var(--den-mi-hl-bad); }",
    "}",
    ".den-pop .den-mi[aria-checked='true']::after { content: '✓' / ''; margin-left: auto; color: var(--accent-text); }",
    ".den-pop .den-mi-l { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
    ".den-pop .den-mtag { font: 11px var(--mono); color: var(--muted); }",
    ".den-pop .den-hr { height: 1px; background: var(--border); margin: 6px 0; }",
    "body.den-has-shell > #den-content { display: flex; flex-direction: column; flex: 1 1 auto;",
    "  min-height: 0; min-width: 0; position: relative; }",
    "body.den-has-shell > #den-content:focus { outline: none; }",
    "#den-content > .den-ph { display: flex; align-items: flex-end; gap: 16px; flex-wrap: wrap;",
    "  flex: none; margin: 0 0 16px; padding: 20px 24px 0; font: 14px/1.45 var(--sans); color: var(--text); box-sizing: border-box; }",
    ".den-ph h1 { font: 600 22px/1.2 var(--display); margin: 0; padding: 0; text-wrap: balance; color: var(--text); }",
    ".den-ph .sub { color: var(--muted); font-size: 13px; margin: 4px 0 0; padding: 0; min-height: 1.45em; }",
    ".den-ph .act { margin-left: auto; display: flex; gap: 8px; }",
    ".den-ph [hidden], .den-ptabs[hidden], [role='tabpanel'][hidden] { display: none !important; }",
    ".ptabs.den-ptabs { flex: none; margin: 0 24px 18px; }",
    ".ptabs { display: flex; gap: 2px; border-bottom: 1px solid var(--border); overflow-x: auto; }",
    ".ptabs [role='tab'] { background: none; border: 0; padding: 8px 12px; color: var(--muted); cursor: pointer;",
    "  border-bottom: 2px solid transparent; margin: 0 0 -1px; white-space: nowrap; font: inherit; font-size: 14px;",
    "  line-height: 1.45; text-decoration: none; }",
    ".ptabs [role='tab']:hover { color: var(--text); }",
    ".ptabs [role='tab'][aria-selected='true'] { color: var(--text); border-bottom-color: var(--accent); font-weight: 500; }",
    ".den-chip { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--border);",
    "  border-radius: 999px; padding: 3px 10px; background: var(--surface); cursor: pointer; font: inherit;",
    "  font-size: 13px; white-space: nowrap; flex-shrink: 0; color: var(--text); }",
    ".den-chip:hover { border-color: var(--border-strong); }",
    ".den-chip.bad { border-color: color-mix(in srgb, var(--bad) 50%, var(--border)); }",
    ".den-chip .den-n { font-variant-numeric: tabular-nums; }",
    "@media (max-width: 860px) { .den-chip .den-n .den-lbl-l { display: none; } }",
    ".den-chip .den-dot, .den-drawer .den-dot, .den-pal .den-dot { margin: 0; }",
    ".den-chip[aria-expanded='true'] { border-color: var(--border-strong); }",
    ".den-chip[hidden] { display: none; }",
    ".den-bell-sc button { font: inherit; font-size: 12px; background: none; border: 0;",
    "  color: var(--accent-text); cursor: pointer; padding: 2px 4px; }",
    ".den-bell-sc button { font: 500 12px var(--sans); text-transform: none; letter-spacing: normal; }",
    ".den-bell-sc { display: flex; align-items: center; padding: 8px 12px 2px; color: var(--muted);",
    "  font: 11px var(--mono); text-transform: uppercase; letter-spacing: .04em; }",
    ".den-bell-sc span { flex: 1; }",
    ".den-tlink { color: var(--accent-text); }",
    ".den-bell-t { flex: 1; min-width: 0; overflow-wrap: anywhere; }",
    ".den-bell-sub { display: block; margin-top: 2px; color: var(--muted); font-size: 12.5px; }",
    ".den-bell-rv { display: inline; font: 500 12.5px var(--sans); background: none; border: 0;",
    "  color: var(--accent-text); cursor: pointer; padding: 4px 0; margin-top: 2px; }",
    ".den-bell-det { display: block; margin-top: 4px; padding: 6px 8px; border-radius: 6px;",
    "  background: var(--surface-2, var(--surface)); border: 1px solid var(--border);",
    "  color: var(--text); font-size: 12.5px; }",
    ".den-bell-det[hidden] { display: none; }",
    ".den-bell-row.den-bell-allow { align-items: flex-start; }",
    ".den-bell-detl { overflow-wrap: anywhere; } .den-bell-detl a, .den-ap-det a { color: var(--accent-text); }",
    ".den-bell-cdl { display: grid; grid-template-columns: auto 1fr; gap: 4px 10px; margin: 8px 0 0; font-size: 12.5px; }",
    ".den-bell-cr { display: contents; }",
    ".den-bell-cdl dt { color: var(--muted); }",
    ".den-bell-cdl dd { margin: 0; overflow-wrap: anywhere; }",
    ".den-bell-cb { display: flex; gap: 6px; flex-shrink: 0; }",
    "@media (max-width: 600px) { .den-bell-row.den-bell-coach { flex-wrap: wrap; }",
    "  .den-bell-coach .den-bell-cb { flex-direction: column; width: 100%; }",
    "  .den-bell-coach .den-bell-cb .den-btn { width: 100%; min-height: 44px; } }",
    "@media (max-width: 600px) { .den-bell-rv { display: inline-flex; align-items: center; min-height: 44px; padding: 0 4px 0 0; } }",
    ".den-bell-tw { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 2px; }",
    ".den-bell-t.long { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }",
    ".den-bell-row.rep { padding-left: 28px; }",
    ".den-bell-page { flex: none; font-size: 12px; color: var(--accent-text); white-space: nowrap; }",
    ".den-bell-row.opens { cursor: pointer; }",
    ".den-bell-x, .den-bell-row .den-ib { font: 500 11px var(--mono); background: none; color: var(--muted);",
    "  border: 1px solid var(--border); border-radius: 999px; padding: 0 6px; min-height: 20px; cursor: pointer; }",
    ".den-bell-row .den-ib { border-color: transparent; }",
    ".den-bell-older { display: block; width: 100%; text-align: left; font: inherit; color: var(--muted);",
    "  background: none; border: 0; border-top: 1px solid var(--border); padding: 8px 12px; cursor: pointer; }",
    ".den-bell-older::before { content: '\\25B8  '; }",
    ".den-bell-older[aria-expanded=true]::before { content: '\\25BE  '; }",
    ".den-bell-ask { margin: 8px 12px; padding: 10px 12px; border: 1px solid var(--border-strong); border-radius: 8px;",
    "  background: var(--bg); }",
    ".den-bell-ask p { margin: 0 0 6px; }",
    ".den-bell-ask div { display: flex; gap: 8px; }",
    "@media (max-width: 480px) {",
    "  .den-bell-x, .den-bell-row .den-ib, .den-tbtn { min-height: 32px; min-width: 32px; } }",
    "@media (pointer: coarse) and (max-width: 767px) { .den-toast .den-tbtn, .den-toast .den-tx { position: relative; }",
    "  .den-toast .den-tbtn::after, .den-toast .den-tx::after { content: ''; position: absolute; left: 50%; top: 50%;",
    "  width: 100%; height: 100%; min-width: var(--tap, 44px); min-height: var(--tap, 44px); transform: translate(-50%, -50%); } }",
    "#den-lock { border-color: color-mix(in srgb, var(--warn) 55%, var(--border)); }",
    ".den-dot.run { background: var(--accent); animation: den-pulse 1.2s infinite; }",
    ".den-dot.pending { background: var(--faint); animation: den-pulse 1.2s infinite; }",
    "@keyframes den-pulse { 50% { opacity: .35; } }",
    "@media (prefers-reduced-motion: reduce) { .den-dot.run, .den-dot.pending { animation: none; } }",
    "a.den-pvisit { text-decoration: none; display: inline-flex; align-items: center; justify-content: center; }",
    "a.den-pvisit { display: grid; }",
    ".den-drawer { position: fixed; top: 0; right: 0; bottom: 0; width: min(420px, 100%); z-index: 41;",
    "  box-sizing: content-box; background: var(--surface); border-left: 1px solid var(--border);",
    "  box-shadow: var(--shadow); display: flex; flex-direction: column; font: 14px/1.45 var(--sans);",
    "  color: var(--text); }",
    ".den-drawer :focus-visible, .den-pal :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }",
    ".den-drawer .den-dh { display: flex; align-items: center; gap: 10px; padding: 14px 16px;",
    "  border-bottom: 1px solid var(--border); }",
    ".den-drawer .den-dh h2 { margin: 0; font: 600 16px var(--display); flex: 1; }",
    ".den-drawer .den-db { overflow-y: auto; padding: 12px 16px 24px; display: grid; gap: 16px; align-content: start; }",
    ".den-drawer .den-none { margin: 0; color: var(--muted); }",
    ".den-sec { font: 600 13px var(--mono); text-transform: uppercase; letter-spacing: .07em; color: var(--muted);",
    "  margin: 0 0 10px; }",
    ".den-cards, .den-grps { display: grid; gap: 14px; }",
    ".den-cards { gap: 8px; }",
    ".den-prob-card { border: 1px solid color-mix(in srgb, var(--bad) 45%, var(--border));",
    "  background: color-mix(in srgb, var(--bad) 7%, var(--surface)); border-radius: var(--radius);",
    "  padding: 10px 12px; display: grid; gap: 6px; }",
    ".den-prob-card .den-t { display: flex; gap: 8px; align-items: center; font-weight: 600; }",
    ".den-prob-card .den-t .den-mono { font-weight: 400; color: var(--muted); }",
    ".den-prob-card .den-s { color: var(--muted); font-size: 12.5px; overflow-wrap: anywhere; }",
    ".den-prob-card .den-a { display: flex; gap: 6px; flex-wrap: wrap; }",
    ".den-grp h3 { margin: 0 0 6px; font: 600 12px var(--mono); color: var(--muted); display: flex;",
    "  justify-content: space-between; text-transform: uppercase; letter-spacing: .06em; }",
    ".den-svl { display: grid; gap: 2px; }",
    ".den-svl button { display: flex; align-items: center; gap: 8px; background: none; border: 0; padding: 4px 6px;",
    "  border-radius: 5px; cursor: pointer; text-align: left; font: inherit; color: inherit; min-width: 0; }",
    ".den-svl button:hover { background: var(--sunken); }",
    ".den-svl .den-mono { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
    ".den-svl .den-ms { margin-left: auto; font: 12px var(--mono); color: var(--faint);",
    "  font-variant-numeric: tabular-nums; white-space: nowrap; }",
    ".den-pal-wrap { position: fixed; inset: 0; z-index: 50; display: grid; justify-items: center;",
    "  align-items: start; padding: 12vh 16px 0; background: rgb(0 0 0 / 0.35); font: 14px/1.45 var(--sans);",
    "  color: var(--text); }",
    ".den-pal { width: min(620px, 100%); box-sizing: content-box; background: var(--raised);",
    "  border: 1px solid var(--border-strong); border-radius: 12px; box-shadow: var(--shadow); overflow: hidden; }",
    ".den-pal input { width: 100%; box-sizing: border-box; border: 0; border-bottom: 1px solid var(--border);",
    "  background: transparent; padding: 14px 16px; font-family: var(--sans); font-size: 16px; color: var(--text);",
    "  line-height: normal; outline: none; margin: 0; }",
    ".den-pal ul { list-style: none; margin: 0; padding: 6px; max-height: 50vh; overflow-y: auto; }",
    ".den-pal li { display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-radius: 7px; cursor: pointer; }",
    ".den-pal li[aria-selected='true'] { background: color-mix(in srgb, var(--accent) 16%, transparent); }",
    ".den-pal li .den-pal-l { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
    ".den-pal li .den-kind { margin-left: auto; font: 11px var(--mono); color: var(--faint); text-transform: uppercase;",
    "  letter-spacing: .05em; white-space: nowrap; }",
    ".den-pal li .den-sub { color: var(--faint); font: 12px var(--mono); white-space: nowrap; }",
    ".den-pal li.den-off .den-pal-l { color: var(--muted); }",
    ".den-pal li.den-off .den-sub { font: 12px var(--sans); white-space: normal; min-width: 0; }",
    ".den-pal li.den-pal-empty { cursor: default; color: var(--muted); }",
    ".den-pal .den-foot { display: flex; gap: 14px; padding: 8px 14px; border-top: 1px solid var(--border);",
    "  color: var(--faint); font-size: 12px; flex-wrap: wrap; }",
    ".den-pop form { display: grid; gap: 8px; padding: 6px 8px 8px; width: 260px; box-sizing: content-box; margin: 0; }",
    ".den-pop input:not([type='checkbox']) { border: 1px solid var(--border); background: var(--bg); color: var(--text);",
    "  border-radius: var(--radius-button); padding: 6px 8px; font: inherit; font-size: 13.3333px; line-height: normal; }",
    ".den-pop .den-note, .den-pop .den-mnote { color: var(--muted); font-size: 12.5px; margin: 0; }",
    ".den-pop .den-mnote { padding: 4px 8px; max-width: 260px; }",
    ".den-lock-form { display: grid; gap: 8px; margin: 0; padding: 8px 0; }",
    ".den-lock-form .den-note { color: var(--muted); font-size: 12.5px; margin: 0; }",
    ".den-lock-save { display: flex; gap: 6px; align-items: center; color: var(--muted); font-size: 12.5px; }",
    ".den-lock-save[hidden], .den-lock-err[hidden], .den-mslot[hidden] { display: none; }",
    ".den-lock-err { color: var(--bad); font-size: 12.5px; }",
    "h1, h2, h3, th { word-break: keep-all; overflow-wrap: break-word; }",
    ".den-pop.den-svp { width: 340px; max-width: calc(100vw - 16px); box-sizing: border-box; padding: 0;",
    "  max-height: calc(100dvh - 16px); overflow-y: auto; min-width: 0; }",
    ".den-svp-h { display: grid; gap: 4px; padding: 12px 12px 10px; border-bottom: 1px solid var(--border); }",
    ".den-svp-t { display: flex; align-items: center; gap: 8px; min-width: 0; }",
    ".den-svp-t .den-dot, .den-svp-ag .den-dot, .den-svp-line .den-dot { margin: 0; }",
    ".den-svp-t b { flex: 1; min-width: 0; font: 600 14px/21px var(--mono); overflow: hidden;",
    "  text-overflow: ellipsis; white-space: nowrap; }",
    ".den-svp-x { padding: 2px 6px; margin: -4px -6px -4px 0; }",
    ".den-svp-meta { display: flex; align-items: center; gap: 4px 8px; flex-wrap: wrap; font-size: 12.5px; color: var(--muted); }",
    ".den-wsp { font: 11px/16px var(--mono); border-radius: 999px; padding: 0 7px; white-space: nowrap;",
    "  border: 1px solid var(--border); color: var(--muted); }",
    ".den-svp-st { color: var(--ok); } .den-svp-st.bad { color: var(--bad); }",
    ".den-svp-st.off { color: var(--faint); } .den-svp-st.run { color: var(--accent-text); }",
    ".den-svp-ms { font: 11.5px var(--mono); color: var(--faint); }",
    ".den-svp-url { font: 12px/17px var(--mono); color: var(--faint); overflow-wrap: anywhere; }",
    ".den-svp-acts { display: flex; gap: 6px; flex-wrap: wrap; padding: 10px 12px; }",
    ".den-svp-sec { display: grid; gap: 6px; padding: 8px 12px 10px; border-top: 1px solid var(--border); }",
    ".den-svp-k { font: 11px/16px var(--mono); color: var(--faint); text-transform: uppercase; letter-spacing: .07em; }",
    ".den-svp-line { display: flex; align-items: center; gap: 8px; font-size: 13px; }",
    ".den-svp-line .den-svp-sp { margin-left: auto; }",
    ".den-svp-ok { color: var(--ok); } .den-svp-bad { color: var(--bad); } .den-svp-none { color: var(--faint); }",
    ".den-svp-ag { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; gap: 0 8px;",
    "  align-items: center; font-size: 13px; }",
    ".den-svp-nm { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
    ".den-svp-as { font: 11px var(--mono); color: var(--faint); white-space: nowrap; }",
    ".den-wbdg { font: 10.5px var(--mono); color: var(--warn); border: 1px solid color-mix(in srgb, var(--warn) 45%, transparent);",
    "  border-radius: 999px; padding: 0 6px; }",
    ".den-svp-help { font-size: 12px; color: var(--faint); line-height: 1.4; }",
    ".den-svp-sub { font-size: 11.5px; color: var(--muted); }",
    ".den-svp-off .den-svp-nm { color: var(--faint); font-weight: 400; }",
    ".den-svp-also { display: grid; gap: 6px; } .den-svp-also > summary { font-size: 11.5px; color: var(--muted); cursor: pointer; }",
    ".den-svp-also[open] > summary { margin-bottom: 4px; }",
    ".den-svp-foot { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; padding: 8px 12px 10px;",
    "  border-top: 1px solid var(--border); }",
    ".den-svp-grow { margin-left: auto; }",
    ".den-lnk { color: var(--accent-text); cursor: pointer; font: inherit; font-size: 12.5px; text-decoration: underline;",
    "  background: none; border: 0; padding: 0; }",
    ".den-scrim.den-svp-scrim { z-index: 43; }",
    ".den-pop.den-svp.den-sheet.den-toplayer { top: auto !important; left: 0 !important; right: 0 !important;",
    "  bottom: 0 !important; width: auto; max-width: none; border-bottom: 0; border-radius: 14px 14px 0 0;",
    "  max-height: 85dvh; padding-bottom: env(safe-area-inset-bottom, 0px); }",
    ".den-pop.den-svp.den-sheet::before { content: ''; display: block; width: 36px; height: 4px; border-radius: 2px;",
    "  background: var(--border-strong); margin: 8px auto 0; }",
    ".den-pop.den-svp.den-sheet .den-svp-acts .den-btn { flex: 1 1 auto; padding: 9px 12px; }",
    ".den-toast { position: fixed; bottom: 70px; left: 50%; transform: translateX(-50%);",
    "  background: var(--raised); border: 1px solid var(--border-strong); border-radius: 8px;",
    "  padding: 8px 14px; box-shadow: var(--shadow); z-index: 60; font: 14px/1.45 var(--sans);",
    "  color: var(--text); }",
    ".den-toast-err { display: flex; align-items: center; gap: 10px; max-width: min(640px, calc(100vw - 32px));",
    "  border-color: color-mix(in srgb, var(--bad) 45%, var(--border-strong)); }",
    ".den-toast-act { display: flex; align-items: center; gap: 10px; max-width: min(640px, calc(100vw - 32px)); }",
    ".den-tacts { display: flex; align-items: center; gap: 10px; flex: none; }",
    ".den-tlink { white-space: nowrap; }",
    "@media (max-width: 480px) { .den-toast-act { flex-direction: column; align-items: stretch;",
    "  width: calc(100vw - 32px); box-sizing: border-box; gap: 8px; }",
    "  .den-tacts { justify-content: space-between; } }",
    ".den-toast-err .den-te-ic { color: var(--bad); }",
    ".den-toast-err .den-te-msg { display: flex; flex-direction: column; min-width: 0; overflow-wrap: anywhere; }",
    ".den-toast-err .den-te-id { font: 11px var(--mono); color: var(--faint); }",
    "@media (max-width: 480px) { .den-toast-err { flex-wrap: wrap; width: calc(100vw - 32px); box-sizing: border-box;",
    "  row-gap: 4px; } .den-toast-err .den-te-msg { flex: 1 1 0; } .den-toast-err .den-tx { order: 1; } .den-toast-err::after { content: ''; order: 2; flex-basis: 100%; } .den-toast-err .den-tbtn { order: 3; flex: none; } }",
    ".den-tbtn { border: 1px solid var(--border); background: var(--surface); color: var(--text);",
    "  border-radius: var(--radius-button); padding: 2px 9px; font: 500 12.5px/1.45 var(--sans);",
    "  cursor: pointer; white-space: nowrap; }",
    ".den-tbtn:hover { border-color: var(--border-strong); }",
    ".den-tx { border: 0; background: none; color: var(--faint); cursor: pointer; font: 16px/1 var(--sans); padding: 0 2px; }",
    ".den-tx:hover { color: var(--text); }",
    ".den-toast :focus-visible, .den-banners :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }",
    ".den-banners { flex: none; margin: 16px 24px 0; display: grid; gap: 8px; font: 14px/1.45 var(--sans); }",
    ".den-banners.den-banners-inset { margin: 0 0 16px; }",
    ".den-banners[hidden] { display: none; }",
    ".den-banner { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; font-size: 12.5px;",
    "  color: var(--muted); border: 1px dashed var(--border-strong); border-radius: var(--radius);",
    "  padding: 8px 12px; }",
    ".den-banner b { color: var(--text); }",
    ".den-banner.warn { border-color: color-mix(in srgb, var(--warn) 55%, var(--border-strong)); }",
    ".den-banner .den-bn-ic { color: var(--warn); }",
    ".den-banner .den-bn-t { color: var(--text); }",
    ".den-banner .den-bn-n { font: 11px var(--mono); color: var(--faint); }",
    ".den-banner .den-tbtn { margin-left: auto; align-self: center; }",
    ".den-banner .den-bn-body { flex: 1 1 0; min-width: 0; overflow-wrap: anywhere; }",
    ".den-banner .den-bn-body b { display: block; font-size: 14px; }",
    ".den-banner .den-bn-body .den-bn-t { margin-right: 6px; }",
    ".den-banner .den-bn-a { color: var(--accent-text); text-decoration: underline; }",
    ".den-banner .den-bn-x { flex: 0 0 44px; margin: -12px -10px -12px auto; align-self: flex-start; width: 44px; height: 44px; padding: 0; border: 0; background: transparent; color: var(--muted); font-size: 22px; line-height: 1; cursor: pointer; border-radius: var(--radius-button, 8px); }",
    ".den-banner .den-bn-x:hover { color: var(--text); background: var(--surface-2, transparent); }",
    ".den-dock { flex: none; order: 99; position: sticky; bottom: 0; z-index: 14; min-width: 0;",
    "  border-top: 1px solid var(--border); background: var(--surface); font: 14px/1.45 var(--sans);",
    "  color: var(--text); box-sizing: content-box; }",
    ".den-dock :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }",
    ".den-dock .den-bar { display: flex; align-items: center; gap: 10px; box-sizing: content-box;",
    "  padding: 6px max(16px, env(safe-area-inset-right, 0px)) calc(6px + env(safe-area-inset-bottom, 0px)) 16px;",
    "  font-size: 13px; color: var(--muted); }",
    ".den-dock .den-bar b { color: var(--text); font-weight: 500; }",
    "@media (max-width: 520px) { #den-new-agent { display: none; } }",
    ".den-dock .den-runs-l { display: flex; gap: 6px; overflow-x: auto; flex: 1; min-width: 0; }",
    ".den-dock .den-rtab-w { position: relative; display: inline-flex; flex: none; }",
    ".den-dock .den-rtab { display: inline-flex; gap: 6px; align-items: center; border: 1px solid var(--border);",
    "  border-radius: 6px; padding: 2px 8px; background: var(--bg); cursor: pointer; white-space: nowrap;",
    "  font: 12px var(--mono); color: inherit; box-sizing: content-box; margin: 0; }",
    ".den-dock .den-rtab[aria-selected='true'] { border-color: var(--accent); }",
    ".den-dock .den-rtab .den-dot { margin: 0; }",
    ".den-dock .den-rtab.den-x { padding-right: 22px; }",
    ".den-dock .den-rtab-x { position: absolute; top: 0; bottom: 0; right: 4px; display: flex; align-items: center;",
    "  padding: 0 3px; border: 0; background: none; cursor: pointer; font: 13px var(--sans); color: var(--faint); }",
    ".den-dock .den-rtab-x:hover { color: var(--bad); }",
    ".den-dock .den-dock-acts { display: flex; gap: 2px; flex: none; }",
    ".den-dock pre { margin: 0; height: 170px; overflow: auto; max-height: 50vh; padding: 10px 16px; font: 12px/1.5 var(--mono);",
    "  background: var(--sunken); border-top: 1px solid var(--border); color: var(--muted);",
    "  box-sizing: content-box; white-space: pre-wrap; word-break: break-all; }",
    ".den-dock pre a { color: var(--accent-text); }",
    ".den-dock pre .cmd { color: var(--accent-text); }",
    ".den-dock pre .err, .den-dock pre .done-fail { color: var(--bad); }",
    ".den-dock pre .warn, .den-dock pre .done-none { color: var(--warn); }",
    ".den-dock pre .ok, .den-dock pre .done-ok { color: var(--ok); }",
    ".den-dock pre .phase { color: var(--text); font-weight: 600; }",
    ".den-dock-grip { display: none; position: absolute; left: 0; right: 0; top: -3px; height: 6px;",
    "  cursor: ns-resize; z-index: 1; }",
    ".den-dock.open .den-dock-grip { display: block; }",
    "@media (max-width: 479.98px) {",
    "  .den-dock .den-ib, .den-dock .den-rtab { min-height: 32px; min-width: 32px; }",
    "}",
    '[data-pc="blue"] { --pc: var(--pc-blue); }',
    '[data-pc="teal"] { --pc: var(--pc-teal); }',
    '[data-pc="green"] { --pc: var(--pc-green); }',
    '[data-pc="purple"] { --pc: var(--pc-purple); }',
    '[data-pc="pink"] { --pc: var(--pc-pink); }',
    '[data-pc="gold"] { --pc: var(--pc-gold); }',
    '[data-pc="brown"] { --pc: var(--pc-brown); }',
    '[data-pc="slate"] { --pc: var(--pc-slate); }',
    ".den-pc { display: inline-block; width: 10px; height: 10px; border-radius: 50%;",
    "  background: var(--pc, var(--faint)); flex: none; vertical-align: 0; margin-inline-end: 6px; }",
  ].join("\n");
  document.head.appendChild(style);
})();
