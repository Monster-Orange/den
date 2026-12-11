import { testedLookup } from "../../../scripts/train-cut.mjs";

const gone = () => Object.assign(new Error("no"), { status: 1 });

const flake = (f, name) => {
  f.tries = f.tries ?? {};
  f.tries[name] = (f.tries[name] ?? 0) + 1;
  if (f.tries[name] <= (f.flaky?.[name] ?? 0))
    throw new Error(f.boom ?? `boom ${name}`);
};

const ghLookup = (f) =>
  testedLookup({
    repo: "o/r",
    get(p) {
      f.calls.push(["gh.get", p]);
      const head = /head_sha=(\w+)/.exec(p)?.[1];
      if (!head && f.ghRuns.headOnly) throw new Error("runs-list");
      return { workflow_runs: f.ghRuns[head ?? "list"] ?? [] };
    },
    testedOf(_repo, id) {
      f.calls.push(["gh.artifact", String(id)]);
      return f.ghRuns.artifacts[id];
    },
  });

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
        if (f.ancestors?.[b]?.includes(a)) return "";
        if (!new Set(f.hasMain).has(b)) throw gone();
        return "";
      }
      if (f.ancestors?.[b]) {
        if (!f.ancestors[b].includes(a)) throw gone();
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
    if (args[0] === "show" && args[1].endsWith(":tests/quarantine.json"))
      return JSON.stringify(f.quarantine ?? { entries: [] });
    if (args[0] === "show")
      return JSON.stringify({
        version: f.versionAt?.[args[1].split(":")[0]] ?? f.version,
      });
    if (args[0] === "diff")
      return (f.diff?.[`${args[2]} ${args[3]}`] ?? []).join("\n");
    if (args[0] === "ls-remote") {
      const head = f.remoteHeads?.[args[2].replace("refs/heads/", "")];
      return head ? `${head}\t${args[2]}` : "";
    }
    if (args[0] === "rev-parse" && args[1] === "origin/main") return "mainsha";
    if (args[0] === "rev-parse" && args[1] === "origin/next/queue")
      return f.commits[0];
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
    if (args[0] === "log" && args.includes("--first-parent"))
      return f.merges.map((s, i) => `h${i}\tp${i} q${i}\t${s}`).join("\n");
    if (args[0] === "log") {
      const i = Number(/^p(\d+)\.\.q/.exec(args.at(-1))[1]);
      return (f.prCommits?.[f.merges[i]] ?? []).join("\n");
    }
    if (args.includes("tag") && args.includes("-s")) return "";
    if (args[0] === "push") return "";
    throw new Error(`unfaked git ${k}`);
  },
  async tested(sha) {
    flake(f, "tested");
    if (f.ghRuns) return (f.lookup ??= ghLookup(f))(sha);
    f.testedCalls = (f.testedCalls ?? 0) + 1;
    return f.tested[Math.min(f.testedCalls, f.tested.length) - 1];
  },
  mainMerge(a) {
    (f.mainMerges ??= []).push(a);
    return "mm1";
  },
  versionCommit(a) {
    f.versionCommits.push(a);
    return "vc1";
  },
  pr: {
    async get(n) {
      f.calls.push(["pr.get", String(n)]);
      return {
        ...(f.prs[n] ?? { title: "", body: "" }),
        base: { repo: { full_name: "o/r" } },
      };
    },
    async find(branch) {
      return f.openPrs?.[branch] ?? null;
    },
    async open(a) {
      f.opened.push(a);
      return 900;
    },
    async merge(n, head) {
      flake(f, "merge");
      f.calls.push(["pr.merge", String(n), head]);
      if (head === "mm1") {
        f.commits.unshift("s1");
        f.hasMain = [...f.hasMain, "s1"];
      }
    },
    async view() {
      flake(f, "view");
      const v = Array.isArray(f.view) ? f.view.shift() : f.view;
      if (Array.isArray(f.view) && !f.view.length) f.view = v;
      return v;
    },
    async required() {
      flake(f, "required");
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
  now: () => new Date(f.today ?? "2026-12-11T17:00:00Z"),
  issue: {
    async comments(n) {
      flake(f, "comments");
      return f.comments?.[n] ?? [];
    },
    async comment(n, body) {
      ((f.comments ??= {})[n] ??= []).push(body);
    },
  },
  warn: (w) => (f.warnings ??= []).push(w),
  out: (l) => f.out.push(l),
  lockDir: f.lock,
  signingKey: "/k",
});
