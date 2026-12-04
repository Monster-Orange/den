export const makeDeps = (f) => ({
  git(args) {
    f.calls.push(args);
    const k = args.join(" ");
    if (f.failOn && k.startsWith(f.failOn)) throw new Error(`boom ${k}`);
    if (args[0] === "fetch") return "";
    if (args[0] === "rev-list") return f.commits.join("\n");
    if (args[0] === "merge-base") {
      if (args[1] !== "--is-ancestor") throw new Error("shape");
      const [a, b] = [args[2], args[3]];
      if (a === "origin/main") {
        if (!new Set(f.hasMain).has(b))
          throw Object.assign(new Error("no"), { status: 1 });
        return "";
      }
      const ia = f.commits.indexOf(a);
      const ib = f.commits.indexOf(b);
      if (ia < ib || ia === -1)
        throw Object.assign(new Error("no"), { status: 1 });
      return "";
    }
    if (args[0] === "show") return JSON.stringify({ version: f.version });
    if (args[0] === "tag" && args[1] === "-l") {
      return Object.keys(f.tags).join("\n");
    }
    if (args[0] === "rev-parse")
      return f.tags[args[1].replace(/\^\{commit\}$/, "")];
    if (args[0] === "log") {
      return Object.entries(f.bodies)
        .map(([, b]) => b)
        .join("\n");
    }
    if (args.includes("tag") && args.includes("-s")) return "";
    if (args[0] === "push") return "";
    throw new Error(`unfaked git ${k}`);
  },
  async checkRuns(sha) {
    return new Set(f.green).has(sha) ? "success" : "failure";
  },
  alert(a) {
    f.alerts.push(a);
  },
  out: (l) => f.out.push(l),
  lockDir: f.lock,
  signingKey: "/k",
});
