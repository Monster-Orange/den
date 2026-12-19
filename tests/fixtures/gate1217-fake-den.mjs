const WORKSPACES = {
  north: { services: { shop: {}, "shop/db": {}, common: {} } },
  south: { services: { blog: {}, common: {} } },
};

export function fakeBed({ policy = "good" } = {}) {
  let scope = "all";
  let pins = [];
  const ownersOf = (item) => {
    const repo = item.split("/")[0];
    return Object.keys(WORKSPACES).filter((ws) =>
      Object.keys(WORKSPACES[ws].services).some(
        (k) => k.split("/")[0] === repo,
      ),
    );
  };
  const migrate = (p) => {
    if (typeof p !== "string")
      return [{ item: p.item, project: p.project ?? null }];
    const o = ownersOf(p);
    if (policy === "one-owner")
      return [{ item: p, project: o.length === 1 ? o[0] : null }];
    if (!o.length && policy === "drops-unowned") return [];
    if (!o.length && policy === "gives-unowned-a-project")
      return [{ item: p, project: "north" }];
    return o.length
      ? o.map((project) => ({ item: p, project }))
      : [{ item: p, project: null }];
  };
  const page = {
    project: null,
    async evaluate(fn) {
      const src = String(fn);
      if (src.includes("getState"))
        return { loaded: true, project: page.project };
      if (src.includes("data-svpanel"))
        return [
          ...new Set(
            pins
              .filter((p) => !page.project || p.project === page.project)
              .map((p) => p.item),
          ),
        ];
      throw new Error(`fake page: no evaluate for ${src.slice(0, 80)}`);
    },
  };
  const ctx = {
    page,
    browser: "chromium",
    width: 1280,
    async api(path, init) {
      const body = init?.body ? JSON.parse(init.body) : null;
      if (path === "/api/settings") {
        if (body) {
          pins = body.shell.pins.flatMap(migrate);
          return { ok: true };
        }
        return { shell: { pins: pins.map((p) => ({ ...p })) } };
      }
      if (path === "/api/scope") {
        if (body) scope = body.scope;
        return { scope };
      }
      if (path === "/api/workspaces")
        return { workspaces: WORKSPACES, active: ["north", "south"] };
      return null;
    },
    async goto(p) {
      p.project = scope === "all" ? null : scope;
    },
    cli(args) {
      if (args[0] !== "doctor") return { code: 2, out: "", err: "no such" };
      const kept =
        policy === "no-doctor"
          ? []
          : pins.filter((p) => p.project === null).map((p) => p.item);
      const checks = [
        { id: "node", status: "ok", detail: "v24" },
        ...(kept.length
          ? [
              {
                id: "pins",
                status: "ok",
                detail: `${kept.length} kept with no project`,
                code: "kept",
                kept,
                skipped: [],
              },
            ]
          : []),
      ];
      return { code: 0, out: JSON.stringify({ ok: true, checks }), err: "" };
    },
    async until(f) {
      for (let i = 0; i < 20; i++) if (await f()) return i;
      return null;
    },
    async shot() {},
  };
  return {
    ctx,
    scope: () => scope,
    pins: () => pins.map((p) => ({ ...p })),
    seed: (list) => {
      pins = list.map((p) => ({ ...p }));
    },
  };
}
