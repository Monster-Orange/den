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
    if (args[0] === "show") return JSON.stringify({ version: f.version });
    if (
      args[0] === "tag" &&
      args[1] === "-l" &&
      args[2]?.startsWith("--format")
    )
      return f.annotations[args[3]] ?? "";
    if (args[0] === "tag" && args[1] === "-l")
      return Object.keys(f.tags).join("\n");
    if (args[0] === "rev-parse")
      return f.tags[args[1].replace(/\^\{commit\}$/, "")];
    if (args[0] === "log") return f.merges.join("\n");
    if (args.includes("tag") && args.includes("-s")) return "";
    if (args[0] === "push") return "";
    throw new Error(`unfaked git ${k}`);
  },
  async checkRuns(sha) {
    return new Set(f.green).has(sha) ? "success" : "failure";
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
    async merge(n) {
      f.calls.push(["pr.merge", String(n)]);
    },
    async view() {
      return f.view;
    },
  },
  sleep: async () => {},
  mergeWaitMs: 1000,
  alert(a) {
    f.alerts.push(a);
  },
  record: (r) => f.records.push(r),
  out: (l) => f.out.push(l),
  lockDir: f.lock,
  signingKey: "/k",
});
