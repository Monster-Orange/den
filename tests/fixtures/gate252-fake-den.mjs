const ID = "gate-252-mode";
const WS = "north";
const ORDER = ["ask", "edits", "auto", "all"];
const CATALOG = {
  "ag.more": "More for {id}",
  "ag.openName": "Open {id} in Agents",
  "ag.mode.item": "Mode: {m}",
  "ag.mode.follow": "Follow project",
  "ag.mode.setS":
    "{id}: {m}, its own setting. Den restarts it at its next idle to take it.",
  "ag.mode.src.own": "its own setting",
  "ag.mode.followS":
    "{id} follows the project now: {m}. Den restarts it at its next idle to take it.",
  "pm.ask": "Ask for everything",
  "pm.edits": "Auto-approve edits in the worktree",
  "pm.auto": "Auto mode",
  "pm.all": "Auto-approve all",
  "pm.name.ask": "Ask",
  "pm.name.edits": "Edits",
  "pm.name.auto": "Auto",
  "pm.name.all": "All",
};
const t = (k, v = {}) =>
  String(CATALOG[k] ?? k).replace(/\{(\w+)\}/g, (m, x) =>
    v[x] != null ? String(v[x]) : m,
  );
const SOURCE = { own: "its own setting", install: "the Den-wide default" };
const ROW_NAME = `${t("ag.openName", { id: `${WS} / tester` })} · idle`;
const ROW_TEXT = `tester ${ID} idle`;

export function fakeBed({ den = "good" } = {}) {
  const RENAME_HELP =
    "  x agents rename <id> <name>\n      Other sessions see it as x-<ws>:<name> from its next start or resume.";
  const st = {
    agent: null,
    session: 1,
    own: den === "startsOwn" ? "auto" : null,
    running: "auto",
    audit:
      den === "oldAudit" || den === "trimmedAudit"
        ? [
            `restarted ${ID} in ${WS} at idle to take mode edits, from its own setting, by Den itself`,
            `restarted ${ID} in ${WS} at idle to take mode auto, from the Den-wide default, by Den itself`,
          ].map((detail) => ({ ts: "2026-01-01T00:00:00.000Z", detail }))
        : [],
    pendingIdle: 0,
    quiet: 0,
  };
  const audit = (detail) =>
    st.audit.push({ ts: new Date().toISOString(), detail });
  const want = () => st.own ?? "auto";
  const source = () => (st.own ? "own" : "install");
  let menuOpen = "closed";
  let said = null;
  let onPost = null;
  let rowShown = null;
  let busyOn = null;
  let watching = null;

  function setMode(m) {
    st.own = m;
    audit(`set ${ID}'s mode to ${m ?? "its project's"} in ${WS}`);
    said = m
      ? t("ag.mode.setS", { id: ID, m: t(`pm.name.${m}`) })
      : t("ag.mode.followS", { id: ID, m: t("pm.name.auto") });
    st.pendingIdle = 2;
    busyOn =
      den === "noBusy" || (den === "noFollowBusy" && m === null)
        ? null
        : den === "busyElsewhere"
          ? "other"
          : "more";
  }

  function typed() {
    st.quiet = 0;
  }

  function idle() {
    if (den === "noRestart" || want() === st.running) return;
    if (++st.quiet < 2) return;
    st.running = want();
    st.session++;
    if (den === "trimmedAudit")
      st.audit = st.audit.filter((e) => !e.ts.startsWith("2026-01-01"));
    if (den !== "noAudit" && den !== "oldAudit")
      audit(
        `restarted ${ID} in ${WS} at idle to take mode ${want()}, from ${SOURCE[source()]}, by Den itself`,
      );
  }

  const fail = (what) => {
    throw new Error(`${what}: not on the page`);
  };
  const radioOf = (name, exact) => {
    for (const m of ORDER) if (name === t(`pm.${m}`)) return m;
    const f = t("ag.mode.follow");
    if (exact ? name === f : f.includes(name)) return "follow";
    return null;
  };
  const checkedOf = (m) =>
    String(m === "follow" ? st.own === null : st.own === m);

  const moreButton = (name, shown) => {
    const only = () => {
      if (name !== t("ag.more", { id: ID })) fail(name);
      if (shown > 1) fail(`strict mode violation: ${name}`);
    };
    return {
      async count() {
        return name === t("ag.more", { id: ID }) ? shown : 0;
      },
      async waitFor() {
        only();
      },
      async click() {
        only();
        menuOpen = "top";
      },
    };
  };

  const page = {
    async waitForSelector() {},
    locator(sel) {
      if (sel.startsWith(`[data-agent="${ID}"][data-ws=`))
        return { getByRole: (role, o = {}) => moreButton(o.name, 1) };
      return {
        async waitFor() {
          fail(sel);
        },
      };
    },
    getByRole(role, o = {}) {
      if (role === "button" && o.name instanceof RegExp) {
        let text = "";
        const found = () => o.name.test(ROW_NAME) && ROW_TEXT.includes(text);
        const row = {
          filter(f) {
            text = f.hasText;
            return row;
          },
          first: () => row,
          async waitFor() {
            if (!found()) fail(String(o.name));
          },
          async click() {
            if (!found()) fail(String(o.name));
          },
          async getAttribute(a) {
            if (!found() || !rowShown) fail(a);
            return (
              {
                "data-tip-mode": rowShown.mode,
                "data-tip-source": rowShown.source,
                title: rowShown.text,
              }[a] ?? null
            );
          },
        };
        return row;
      }
      if (role === "button") return moreButton(o.name, 2);
      if (role === "menuitem")
        return {
          async click() {
            const now = t("ag.mode.item", { m: t(`pm.name.${st.running}`) });
            if (
              menuOpen !== "top" ||
              !(o.name instanceof RegExp ? o.name.test(now) : o.name === now)
            )
              fail(o.name);
            menuOpen = "mode";
          },
        };
      const m = o.name == null ? null : radioOf(o.name, o.exact);
      return {
        async count() {
          if (menuOpen !== "mode") return 0;
          return o.name == null ? 5 : m ? 1 : 0;
        },
        async waitFor() {
          if (menuOpen !== "mode" || (o.name != null && !m)) fail(o.name);
        },
        async getAttribute(a) {
          return a === "aria-checked" ? checkedOf(m) : null;
        },
        async click() {
          if (menuOpen !== "mode" || !m) fail(o.name);
          if (den !== "refused") setMode(m === "follow" ? null : m);
          menuOpen = "closed";
          onPost?.(
            den === "refused"
              ? { status: 403, body: { ok: false, code: "fixture_scope" } }
              : { status: 200, body: { ok: true } },
          );
        },
      };
    },
    waitForResponse(pred, opts = {}) {
      return new Promise((ok, no) => {
        setTimeout(
          () => no(new Error("timeout")),
          Math.min(opts.timeout ?? 50, 50),
        );
        onPost = (x) => {
          const res = {
            url: () =>
              `http://bed.invalid/api/workspaces/${WS}/agents/${ID}/mode`,
            request: () => ({ method: () => "POST" }),
            status: () => x.status,
            json: async () => x.body,
          };
          if (pred(res)) ok(res);
        };
      });
    },
    getByText(text) {
      return {
        async waitFor() {
          if (said !== text) throw new Error("not said");
        },
      };
    },
    async evaluate(fn, arg) {
      if (Array.isArray(arg) && arg.length === 2)
        return den === "noOpenWords" && arg[0] === "ag.openName"
          ? arg[0]
          : t(arg[0], arg[1]);
      if (typeof arg === "string") return rowShown;
      if (String(fn).includes("disconnect"))
        return busyOn === "more" && watching === t("ag.more", { id: ID });
      watching = Array.isArray(arg) ? arg[0] : null;
      busyOn = null;
      return undefined;
    },
  };

  const ctx = {
    url: "http://bed.invalid",
    newPage: () => page,
    async goto() {
      said = null;
      menuOpen = "closed";
      if (den === "noRowMode") {
        rowShown = {};
        return;
      }
      const at = st.own ? "own" : "back";
      const m = den === `${at}RowMode` ? "all" : st.running;
      rowShown = {
        mode: m,
        source: den === `${at}RowSource` ? "persona" : source(),
        text: `mode: ${m[0].toUpperCase()}${m.slice(1)}, from ${st.own && den !== "noOwnWords" ? t("ag.mode.src.own") : "the Den-wide default"}`,
      };
    },
    async shot() {},
    async until(f, _ms) {
      for (let i = 0; i < 20; i++) if (await f()) return i * 100;
      return null;
    },
    cli(args) {
      return {
        code: 0,
        out:
          args[1] === "--help"
            ? den === "noPermissionCmd"
              ? `${RENAME_HELP}\n  x agents permissions-of <id>\n      lists its modes`
              : `${RENAME_HELP}\n  x agents permission <id> [ask|edits]\n      one agent's mode. A running agent\n      restarts at its next idle, on the same conversation, to take it.\n  x agents permission -w <ws> [ask|edits]\n      the project's mode`
            : "",
        err: "",
      };
    },
    async api(p) {
      if (p === "/api/sessions") idle();
      if (p === "/api/sessions")
        return {
          sessions:
            st.agent && den !== "noSession"
              ? [
                  {
                    id: `s${st.session}`,
                    kind: "agent",
                    agent: ID,
                    workspace: WS,
                  },
                ]
              : [],
        };
      if (p === `/api/workspaces/${WS}/agent-modes`)
        return {
          ok: true,
          mode: null,
          agents:
            den === "noRuntime"
              ? []
              : [
                  {
                    agent: ID,
                    mode: want(),
                    source: source(),
                    ...(st.running !== want() ? { running: st.running } : {}),
                  },
                ],
        };
      return { ok: false };
    },
    readBed(rel) {
      return rel === "state:audit.jsonl"
        ? st.audit.map((e) => JSON.stringify(e)).join("\n") + "\n"
        : null;
    },
    agent() {
      return {
        start() {
          st.agent = ID;
        },
        async running() {
          return 10;
        },
        idlePrompt: typed,
        state() {
          return st.agent ? { id: ID } : null;
        },
        remove() {
          st.agent = null;
        },
      };
    },
  };
  return { ctx, removed: () => st.agent === null };
}
