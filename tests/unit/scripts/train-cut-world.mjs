const gone = () => Object.assign(new Error("no"), { status: 1 });

export const makeDeps = (f) => ({
  git(args) {
    f.calls.push(args);
    const k = args.join(" ");
    if (f.failOn && k.startsWith(f.failOn)) throw new Error(`boom ${k}`);
    if (args[0] === "fetch") return "";
    if (args[0] === "rev-list") return f.commits.join("\n");
    if (args[0] === "merge-base") {
      const [a, b] = [args[2], args[3]];
      if (a === "origin/main") {
        if (!new Set(f.hasMain).has(b)) throw gone();
        return "";
      }
      const ia = f.commits.indexOf(a);
      const ib = f.commits.indexOf(b);
      if (ia < ib || ia === -1) throw gone();
      return "";
    }
    if (args[0] === "merge-tree") {
      const t = f.mergeTree[args[3]];
      if (!t) throw gone();
      return t;
    }
    if (args[0] === "show") return JSON.stringify({ version: f.version });
    if (
      args[0] === "tag" &&
      args[1] === "-l" &&
      args[2]?.startsWith("--format")
    )
      return f.annotations[args[3]] ?? "";
    if (args[0] === "tag" && args[1] === "-l")
      return Object.keys(f.tags).join("\n");
    if (args[0] === "rev-parse" && args[1].endsWith("^{tree}"))
      return f.trees[args[1].replace(/\^\{tree\}$/, "")] ?? "T0";
    if (args[0] === "rev-parse")
      return f.tags[args[1].replace(/\^\{commit\}$/, "")];
    if (args[0] === "log") return f.merges.join("\n");
    if (args.includes("tag") && args.includes("-s")) return "";
    if (args[0] === "push") return "";
    throw new Error(`unfaked git ${k}`);
  },
  async tested() {
    f.testedCalls = (f.testedCalls ?? 0) + 1;
    return f.tested[Math.min(f.testedCalls, f.tested.length) - 1];
  },
  versionCommit(a) {
    f.versionCommits.push(a);
    return "vc1";
  },
  pr: {
    async get(n) {
      f.calls.push(["pr.get", String(n)]);
      return f.prs[n] ?? { title: "", body: "" };
    },
    async open(a) {
      f.opened.push(a);
      return 900;
    },
    async merge(n, head) {
      f.calls.push(["pr.merge", String(n), head]);
    },
    async view() {
      const v = Array.isArray(f.view) ? f.view.shift() : f.view;
      if (Array.isArray(f.view) && !f.view.length) f.view = v;
      return v;
    },
    async required() {
      return f.required ?? [];
    },
    async close(n) {
      f.calls.push(["pr.close", String(n)]);
    },
    async update(n) {
      f.calls.push(["pr.update", String(n)]);
    },
  },
  sleep: () => new Promise((r) => setTimeout(r, 5)),
  mergeWaitMs: 1000,
  requiredWaitMs: 300,
  alert(a) {
    f.alerts.push(a);
  },
  record: (r) => f.records.push(r),
  out: (l) => f.out.push(l),
  lockDir: f.lock,
  signingKey: "/k",
});
