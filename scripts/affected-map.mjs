#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { globToRegExp } from "./affected-tests.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAP = path.join(ROOT, "tests", "affected-map.json");
const PUB = "src/ui/server/public";
const SELF = "tests/unit/test-infra/affected-tests.test.ts";

const PAGES = {
  agents: "agents.html",
  terminals: "agents.html",
  settings: "settings.html",
  services: "services.html",
  "local-dev": "local-dev.html",
  graph: "local-dev.html",
  verify: "verify.html",
  "test-runs": "index.html",
  "index.html": "index.html",
  environments: "environments.html",
  release: "release.html",
  edge: "edge.html",
  logs: "logs.html",
  "server-agent": "server-agent.html",
  "embed-connect": "embed-connect.html",
  embed: "embed.html",
  error: "error.html",
};
const ROUTE = new RegExp(
  `(?<=["'\`}t])/(${Object.keys(PAGES)
    .map((k) => k.replace(".", "\\."))
    .join("|")})(?:\\.html)?(?=["'\`?#/$]|\\$\\{)`,
  "g",
);

const SRC_WALKERS = [
  "tests/unit/scripts/words.test.ts",
  "tests/unit/no-fixture-names.test.ts",
  "tests/unit/server/project-wording.test.ts",
  "tests/unit/cli/no-server-imports.test.ts",
];

const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf-8");

function listTests(dir = "tests") {
  return fs
    .readdirSync(path.join(ROOT, dir), { withFileTypes: true })
    .flatMap((e) => {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory())
        return e.name === "fixtures" || e.name === "node_modules"
          ? []
          : listTests(p);
      return e.name.endsWith(".test.ts") ? [p] : [];
    })
    .sort();
}

export function helpersNaming(name, dir = "tests") {
  return fs
    .readdirSync(path.join(ROOT, dir), { withFileTypes: true })
    .flatMap((e) => {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory())
        return e.name === "fixtures" || e.name === "node_modules"
          ? []
          : helpersNaming(name, p);
      return p.includes("/helpers/") &&
        /\.[cm]?[jt]s$/.test(e.name) &&
        read(p).includes(name)
        ? [p]
        : [];
    })
    .sort();
}

function imports(file) {
  const out = new Set();
  const here = path.posix.dirname(file);
  const text = read(`${PUB}/${file}`);
  for (const m of text.matchAll(
    /["'`(](\.?)\/(kit\/)?([a-z0-9-]+\.(?:js|css))/g,
  )) {
    if (m[2] || m[3] === "shell.js") continue;
    const f = m[1] ? path.posix.join(here, m[3]) : m[3];
    if (fs.existsSync(path.join(ROOT, PUB, f))) out.add(f);
  }
  for (const m of text.matchAll(
    /["'`(]\/([a-z][a-z0-9-]*)\/ui\/([a-z0-9][a-z0-9._-]*\.(?:js|css))/g,
  )) {
    if (m[1] === "page-frame" && m[2] === "shell.js") continue;
    const f = `../../../${m[1]}/ui/${m[2]}`;
    if (fs.existsSync(path.join(ROOT, PUB, f))) out.add(f);
  }
  for (const m of text.matchAll(
    /["'`]((?:\.\.\/)+[a-z0-9/._-]+\.(?:js|css))["'`]/g,
  )) {
    const f = path.posix.join(here, m[1]);
    if (fs.existsSync(path.join(ROOT, PUB, f))) out.add(f);
  }
  return [...out];
}

function closure(file) {
  const seen = new Set();
  const todo = [file];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    todo.push(...imports(f));
  }
  return seen;
}

export function pagesOpened(text) {
  const pages = new Set([...text.matchAll(ROUTE)].map((m) => PAGES[m[1]]));
  if (/SERVED_PAGES|served-pages/.test(text))
    Object.values(PAGES).forEach((p) => pages.add(p));
  if (/(?<=["'`}])\/(\?[^"'`]*)?["'`]/.test(text)) pages.add("local-dev.html");
  if (pages.has("local-dev.html") && /fresh/i.test(text))
    pages.add("server-agent.html");
  if (/error-frame-server|sendErrorPage|error\.html/.test(text))
    pages.add("error.html");
  return pages;
}

const STARTS =
  /(?<!function )startDenServer\(|["']bin["'],\s*["']den["']|["']bin\/den["']\)|["']tsx["'],\s*["']dist["']/;

function testImports(file) {
  const out = [];
  for (const m of read(file).matchAll(
    /(?:from|import)\s*\(?\s*["'](\.[^"']+)["']/g,
  )) {
    const p = path.posix.join(path.posix.dirname(file), m[1]);
    const ts = p.replace(/\.js$/, ".ts");
    for (const c of [ts, p])
      if (
        c.startsWith("tests/") &&
        fs.existsSync(path.join(ROOT, c)) &&
        fs.statSync(path.join(ROOT, c)).isFile()
      ) {
        out.push(c);
        break;
      }
  }
  return out;
}

export function startsDen(tests) {
  const memo = new Map();
  const starts = (f, seen) => {
    if (memo.has(f)) return memo.get(f);
    if (seen.has(f)) return false;
    seen.add(f);
    const r =
      STARTS.test(read(f)) || testImports(f).some((i) => starts(i, seen));
    memo.set(f, r);
    return r;
  };
  return tests.filter((t) => starts(t, new Set()));
}

let srcFiles = null;
const shimPaths = () => {
  const f = path.join(ROOT, "scripts", "shims.json");
  return new Set(
    fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf-8")).shims : [],
  );
};
const sources = () => {
  if (srcFiles) return srcFiles;
  const shims = shimPaths();
  return (srcFiles = fs
    .readdirSync(path.join(ROOT, "src"), { recursive: true })
    .map((f) => `src/${f.split(path.sep).join("/")}`)
    .filter((f) => f.endsWith(".ts") && !shims.has(f))
    .sort());
};

export function subjectOf(test, text, declared = {}) {
  const src = sources();
  const stem = path.posix
    .basename(test)
    .replace(/\.test\.ts$/, "")
    .replace(/\.(integration|browser|polling)$/, "");
  const out = new Set(
    src.filter((f) => {
      const b = path.posix.basename(f, ".ts");
      return b === stem || b.startsWith(`${stem}-`);
    }),
  );
  for (const m of (text ?? "").matchAll(
    /(?<![\w/.-])((?:src\/[\w/.-]+\/)?[\w.-]+\.ts)\b/g,
  )) {
    const named = m[1].startsWith("src/")
      ? src.filter((f) => f === m[1])
      : src.filter((f) => path.posix.basename(f) === m[1]);
    if (named.length && named.length <= 2) named.forEach((f) => out.add(f));
  }
  for (const g of declared[test] ?? []) out.add(g);
  return [...out].sort();
}

function starterSubjects(map, tests = listTests()) {
  return startsDen(tests.filter((t) => t !== SELF)).map((t) => [
    t,
    subjectOf(t, read(t), map.subjects ?? {}),
  ]);
}

export function subjectGaps(map) {
  const listed = new Set(map.subjectless ?? []);
  const subj = new Map(starterSubjects(map));
  const missing = [...subj]
    .filter(([t, s]) => !s.length && !listed.has(t))
    .map(([t]) => t);
  const stale = [...listed].filter(
    (t) => !subj.has(t) || subj.get(t).length > 0,
  );
  return {
    missing: missing.sort(),
    stale: stale.sort(),
    empty: emptySubjects(map),
  };
}

function emptySubjects(map) {
  const files = execFileSync("git", ["ls-files"], {
    cwd: ROOT,
    encoding: "utf-8",
  })
    .split("\n")
    .filter(Boolean);
  const out = [];
  for (const [test, globs] of Object.entries(map.subjects ?? {})) {
    if (!fs.existsSync(path.join(ROOT, test))) {
      out.push(`${test}: the test isn't there`);
      continue;
    }
    for (const g of [globs].flat()) {
      const re = typeof g === "string" && g.trim() ? globToRegExp(g) : null;
      if (!re || !files.some((f) => re.test(f)))
        out.push(`${test}: ${JSON.stringify(g)}`);
    }
  }
  return out;
}

const readMap = () => JSON.parse(fs.readFileSync(MAP, "utf-8"));

export function buildRules(map = readMap()) {
  const tests = listTests();
  const specs = tests.filter((t) => t.endsWith(".browser.test.ts"));
  const others = tests.filter(
    (t) => !t.endsWith(".browser.test.ts") && t !== SELF,
  );
  const opens = Object.fromEntries(specs.map((s) => [s, pagesOpened(read(s))]));
  const startsDen = (s) =>
    /signInUrl|\.base|:\$\{port\}|startDenServer|PageServer|errorFrameServer|kitShell/i.test(
      read(s),
    );
  const unknown = specs.filter((s) => !opens[s].size && startsDen(s));

  const pages = fs
    .readdirSync(path.join(ROOT, PUB))
    .filter((f) => f.endsWith(".html"));
  const loadedBy = {};
  for (const p of pages)
    for (const f of closure(p)) (loadedBy[f] ??= new Set()).add(p);
  const groups = {};
  for (const [f, ps] of Object.entries(loadedBy))
    (groups[[...ps].sort().join(",")] ??= []).push(f);
  const rules = Object.entries(groups)
    .sort(
      ([a], [b]) =>
        a.split(",").length - b.split(",").length || a.localeCompare(b),
    )
    .map(([key, files]) => {
      const ps = new Set(key.split(","));
      return {
        when: files.sort().map((f) => path.posix.normalize(`${PUB}/${f}`)),
        run: specs.filter(
          (s) => unknown.includes(s) || [...opens[s]].some((p) => ps.has(p)),
        ),
        why: ps.size > 3 ? `loaded by ${ps.size} pages` : [...ps].join(", "),
      };
    });

  rules.push(
    {
      when: [`${PUB}/settings.html`],
      run: [
        "tests/unit/server/agent-view.integration.test.ts",
        "tests/unit/server/asset-stamp.test.ts",
        "tests/unit/server/d17-claim.integration.test.ts",
        "tests/unit/server/issue-868-signin-methods.integration.test.ts",
        "tests/unit/server/no-secrets-store.integration.test.ts",
        "tests/unit/server/sec1a-request-checks.integration.test.ts",
        "tests/unit/server/sec1b-signin.integration.test.ts",
        "tests/unit/server/sec2a-github-signin.integration.test.ts",
        "tests/unit/server/sec2a-pair.browser.test.ts",
        "tests/unit/server/settings-page.integration.test.ts",
      ],
      why: "settings.html: the tests that GET /settings over HTTP",
    },
    {
      when: [`${PUB}/i18n/**`],
      run: specs.filter((s) => /["'`/=](es|ja)["'`&]/.test(read(s))),
      why: "the es and ja catalogs: the specs that switch language",
    },
    {
      when: [`${PUB}/i18n/*.js`],
      run: [
        "tests/unit/scripts/words.test.ts",
        "tests/unit/server/i18n-pages.browser.test.ts",
        "tests/unit/server/i18n-shell.browser.test.ts",
        "tests/unit/server/one-url-per-module.browser.test.ts",
        "tests/unit/server/kit-dialog.browser.test.ts",
        ...others.filter((t) => /i18n\/(?:en|es|ja|\$\{)/.test(read(t))),
      ],
      importers: ["tests/unit/server/helpers/en-catalog.ts"],
      mentions: true,
      why: "the UI catalogs",
    },
    {
      when: [
        "src/settings/ui/settings-popup.js",
        "src/ui/islands/settings/**",
        "packages/den-ui/src/settings-shell.js",
        "packages/den-ui/src/react/**",
      ],
      run: ["tests/unit/server/confirm-busy.browser.test.ts"],
      importers: ["tests/unit/server/helpers/settings-popup.ts"],
      why: "the Settings pop-up and its React rows: every test that opens a Settings pane (issue 3081)",
    },
    {
      when: [
        `${PUB}/settings-registry.js`,
        "src/settings/ui/settings-registry.js",
        "src/settings/ui/settings-common.js",
        "src/settings/ui/settings-ui-*.js",
        "src/settings/ui/settings-rows-*.js",
        "tests/fixtures/settings-registry-order.json",
      ],
      run: ["tests/unit/server/settings-registry-order.test.ts"],
      importers: ["tests/unit/server/helpers/settings-sources.ts"],
      why: "the Settings rows: their pin and the tests that read them",
    },
    {
      when: [`${PUB}/**`, "src/*/ui/**"],
      run: others.filter(
        (t) =>
          /helpers\/browser-files/.test(read(t)) ||
          (/readdirSync|globSync/.test(read(t)) &&
            /"public"|src\/ui\/server\/public|PUBLIC/.test(read(t))),
      ),
      why: "tests that read every file in public/ (ratchets, tokens, wording, i18n)",
    },
    {
      when: ["src/**"],
      run: SRC_WALKERS,
      why: "tests that walk src/ (words ratchet, fixture names, wording, CLI imports)",
    },
    {
      when: ["docs/**", "README.md", "CONTRIBUTING.md"],
      run: others.filter((t) => /["'`]docs["'`/]|README/.test(read(t))),
      why: "tests that read the docs",
    },
    {
      when: ["CHANGELOG.md"],
      run: tests.filter((t) => t !== SELF && /CHANGELOG/.test(read(t))),
      why: "tests that read the changelog",
    },
    {
      when: ["examples/**"],
      run: others.filter((t) => /["'`]examples["'`/]/.test(read(t))),
      why: "tests that read examples/",
    },
    {
      when: ["src/page-frame/ui/shell.js"],
      run: [...specs, ...others.filter((t) => read(t).includes("shell.js"))],
      importers: helpersNaming("shell.js"),
      why: "the shared shell: every spec, and the tests and helpers that read it",
    },
    ...fs
      .readdirSync(path.join(ROOT, "tests"), { withFileTypes: true })
      .filter((e) => e.isFile() && !/\.[cm]?[jt]s$/.test(e.name))
      .map((e) => e.name)
      .sort()
      .map((f) => ({
        when: [`tests/${f}`],
        run: [
          ...(f === "affected-map.json"
            ? [SELF, "tests/unit/test-infra/queue-merge-tests.test.ts"]
            : []),
          ...others.filter((t) => read(t).includes(f)),
        ],
        why: `tests that read tests/${f}`,
      }))
      .filter((r) => r.run.length),
    {
      when: ["gate/**"],
      run: tests.filter((t) => t.startsWith("tests/unit/test-infra/gate-")),
      why: "the live checks' own tests (runners, shape, clauses)",
    },
  );
  for (const d of fs
    .readdirSync(path.join(ROOT, "tests", "fixtures"), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort()) {
    const esc = d.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const path_ = new RegExp(
      `fixtures(?:/|["'\`]\\s*,\\s*["'\`])${esc}["'\`/]`,
    );
    const part = new RegExp(`join\\([^)]*["'\`]${esc}["'\`]`);
    const names = (t) =>
      path_.test(t) || (/["'`/]fixtures["'`/]/.test(t) && part.test(t));
    const run = tests.filter((t) => t !== SELF && names(read(t)));
    if (run.length)
      rules.push({
        when: [`tests/fixtures/${d}/**`],
        run,
        why: `tests that read tests/fixtures/${d}/`,
      });
  }
  for (const f of fs
    .readdirSync(path.join(ROOT, "scripts"))
    .filter((f) => /\.(m?js|cjs|sh|ts)$/.test(f))
    .sort()) {
    const run = tests.filter((t) => t !== SELF && read(t).includes(f));
    if (run.length)
      rules.push({
        when: [`scripts/${f}`],
        run,
        why: `tests that run scripts/${f}`,
      });
  }
  for (const f of fs
    .readdirSync(path.join(ROOT, "gate"))
    .filter((f) => f.endsWith(".mjs"))
    .sort()) {
    const run = tests.filter(
      (t) => t !== SELF && read(t).includes(`gate/${f}`),
    );
    if (run.length)
      rules.push({
        when: [`gate/${f}`],
        run,
        why: `tests that load gate/${f}`,
      });
  }
  const starters = starterSubjects(map, tests);
  for (const [t, subject] of starters)
    if (subject.length)
      rules.push({
        when: subject,
        run: [t],
        why: "starts Den as a process: its subject",
      });
  const seen = new Set(starters.map(([t]) => t));
  for (const [t, globs] of Object.entries(map.subjects ?? {}))
    if (!seen.has(t))
      rules.push({
        when: [globs].flat().sort(),
        run: [t],
        why: "runs Den as a process (declared): its subject",
      });
  return rules.filter((r) => r.run.length);
}

export async function mapText(map) {
  const prettier = await import("prettier");
  const config = (await prettier.resolveConfig(MAP)) ?? {};
  return prettier.format(JSON.stringify(map, null, 2) + "\n", {
    ...config,
    filepath: MAP,
  });
}

export async function formIssue(text) {
  let map;
  try {
    map = JSON.parse(text);
  } catch (err) {
    return `tests/affected-map.json is not JSON (${err.message})`;
  }
  return (await mapText(map)) === text
    ? null
    : "tests/affected-map.json is not in the generator's form: run node scripts/affected-map.mjs";
}

async function main(argv) {
  const map = readMap();
  const rules = buildRules(map);
  if (argv.includes("--check")) {
    const { missing, stale, empty } = subjectGaps(map);
    for (const e of empty)
      console.error(
        `tests/affected-map.json "subjects": ${e} names no file: fix the path or drop it`,
      );
    for (const t of missing)
      console.error(
        `${t} starts Den but has no subject: name it like its module, or add it to "subjects" in tests/affected-map.json`,
      );
    for (const t of stale)
      console.error(
        `${t} is on "subjectless" but has a subject now (or starts no Den): take it off`,
      );
    if (missing.length || stale.length || empty.length) return 1;
    if (JSON.stringify(map.rules) !== JSON.stringify(rules)) {
      console.error(
        "tests/affected-map.json is out of date: run node scripts/affected-map.mjs",
      );
      return 1;
    }
    const issue = await formIssue(fs.readFileSync(MAP, "utf-8"));
    if (issue) {
      console.error(issue);
      return 1;
    }
    return 0;
  }
  map.rules = rules;
  fs.writeFileSync(MAP, await mapText(map));
  return 0;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = await main(process.argv.slice(2));
}
