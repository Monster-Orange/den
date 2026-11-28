import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { orgHitsWide, orgPatterns } from "../../org-names.js";

export const VISIBILITY_MINUTES = 10;

const NEUTRAL = `"the person", "the project", "the company" or "an internal host"`;

const words = (s) => new Set(s.split(" ").filter(Boolean));

const TITLE = { text: ["-t", "--title"] };
const BODY = { text: ["-b", "--body"], file: ["-F", "--body-file"] };
const COMMENT = { text: ["-c", "--comment"] };
const WRITES = {
  "pr create": {
    flags: [TITLE, BODY],
    more: "-a --assignee -l --label -B --base -H --head -m --milestone -p --project -r --reviewer -T --template --recover",
  },
  "pr edit": {
    flags: [TITLE, BODY],
    more: "-B --base -m --milestone --add-label --remove-label --add-assignee --remove-assignee --add-reviewer --remove-reviewer --add-project --remove-project",
  },
  "pr comment": { flags: [BODY], more: "" },
  "pr review": { flags: [BODY], more: "" },
  "pr merge": {
    flags: [{ text: ["-t", "--subject"] }, BODY],
    more: "--match-head-commit -A --author-email",
  },
  "pr close": { flags: [COMMENT], more: "" },
  "pr reopen": { flags: [COMMENT], more: "" },
  "issue create": {
    flags: [TITLE, BODY],
    more: "-a --assignee -l --label -m --milestone -p --project -T --template --recover",
  },
  "issue edit": {
    flags: [TITLE, BODY],
    more: "-m --milestone --add-label --remove-label --add-assignee --remove-assignee --add-project --remove-project",
  },
  "issue comment": { flags: [BODY], more: "" },
  "issue close": { flags: [COMMENT], more: "-r --reason --duplicate-of" },
  "issue reopen": { flags: [COMMENT], more: "" },
};
const API_VALUES = words(
  "-R --repo -X --method -f --raw-field -F --field -H --header --input -q --jq -t --template -p --preview --hostname --cache",
);
const valuesOf = (w) =>
  words(
    `-R --repo ${w.flags.flatMap((f) => [...f.text, ...(f.file ?? [])]).join(" ")} ${w.more}`,
  );
const fieldName = (flags) =>
  flags
    .find((f) => f.startsWith("--"))
    .replace(/^--/, "")
    .replace(/-file$/, "");

const base = (w) => String(w).slice(String(w).lastIndexOf("/") + 1);

function options(args, valued) {
  const opts = [];
  const pos = [];
  for (let j = 0; j < args.length; j++) {
    const a = args[j];
    const eq = /^(--[a-z-]+)=([\s\S]*)$/.exec(a);
    if (eq) opts.push([eq[1], eq[2]]);
    else if (valued.has(a) && j + 1 < args.length) opts.push([a, args[++j]]);
    else if (a.startsWith("-") && a.length > 1) opts.push([a, null]);
    else pos.push(a);
  }
  return { opts, pos };
}

export function repoFromUrl(u) {
  const m = /github\.com[/:]([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:[/#?]|$)/.exec(
    String(u ?? ""),
  );
  return m ? `${m[1]}/${m[2]}` : null;
}

export function cwdRepo(cwd, env = process.env) {
  if (env.GH_REPO) return env.GH_REPO.replace(/^[^/]+\/(?=[^/]+\/[^/]+$)/, "");
  const r = spawnSync(
    "git",
    [
      "-C",
      cwd || ".",
      "config",
      "--get-regexp",
      "^remote\\..*\\.(url|gh-resolved)$",
    ],
    { encoding: "utf-8", timeout: 3000 },
  );
  if (r.status !== 0 || !r.stdout) return null;
  const urls = new Map();
  let resolved = null;
  for (const line of r.stdout.split("\n")) {
    const m = /^remote\.(.+)\.(url|gh-resolved) (.*)$/.exec(line.trim());
    if (!m) continue;
    if (m[2] === "url") urls.set(m[1], m[3]);
    else if (m[3] === "base") resolved = m[1];
  }
  const pick =
    (resolved && urls.get(resolved)) ||
    urls.get("upstream") ||
    urls.get("github") ||
    urls.get("origin") ||
    [...urls.values()][0];
  return repoFromUrl(pick);
}

export function heredocBodies(src) {
  const out = [];
  const re = /<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1[^\n]*\n/g;
  let m;
  while ((m = re.exec(src))) {
    const rest = src.slice(m.index + m[0].length);
    const lines = rest.split("\n");
    const end = lines.findIndex((l) => l.replace(/^\t+/, "") === m[2]);
    out.push(lines.slice(0, end < 0 ? lines.length : end).join("\n"));
  }
  return out;
}

function readText(f, cwd, home) {
  try {
    let p = String(f);
    if (home && (p === "~" || p.startsWith("~/")))
      p = path.join(home, p.slice(1));
    return fs.readFileSync(path.resolve(cwd || ".", p), "utf-8");
  } catch {
    return null;
  }
}

function wordText(w, ctx) {
  const m = /^\$\(\s*cat\s+(['"]?)([^\s'"()<]+)\1\s*\)$/.exec(String(w));
  if (m) return readText(m[2], ctx.cwd, ctx.home) ?? "";
  return String(w);
}

function fileText(f, ctx) {
  if (f === "-") return ctx.stdin();
  return readText(f, ctx.cwd, ctx.home);
}

export function ghWrite(args, ctx) {
  let rest = args;
  let repoFlag = null;
  while (rest[0] === "-R" || rest[0] === "--repo") {
    repoFlag = rest[1] ?? null;
    rest = rest.slice(2);
  }
  const [group, sub, ...more] = rest;
  const write = WRITES[`${group} ${sub}`];
  const { opts, pos } = options(
    group === "api" ? rest.slice(1) : more,
    write ? valuesOf(write) : API_VALUES,
  );
  const val = (...names) =>
    opts.filter(([k]) => names.includes(k)).map(([, v]) => v);
  repoFlag = val("-R", "--repo")[0] ?? repoFlag;
  const texts = [];
  if (write) {
    for (const f of write.flags) {
      for (const t of val(...f.text))
        if (t != null)
          texts.push({ where: fieldName(f.text), text: wordText(t, ctx) });
      for (const file of f.file ? val(...f.file) : []) {
        const t = file == null ? null : fileText(file, ctx);
        const name = fieldName(f.file);
        if (t != null)
          texts.push({
            where: file === "-" ? `${name} (stdin)` : `${name} file ${file}`,
            text: t,
          });
      }
    }
    const url = pos.map(repoFromUrl).find(Boolean);
    return { what: `gh ${group} ${sub}`, repo: repoFlag ?? url ?? null, texts };
  }
  if (group !== "api") return null;
  const endpoint = String(pos[0] ?? "").replace(/^\//, "");
  const method = (val("-X", "--method")[0] ?? "").toUpperCase();
  const fields = [
    ...val("-f", "--raw-field").map((v) => ({ v, typed: false })),
    ...val("-F", "--field").map((v) => ({ v, typed: true })),
  ];
  const input = val("--input")[0];
  const writes =
    method !== "GET" &&
    (["POST", "PATCH", "PUT"].includes(method) || fields.length || input);
  if (!writes) return null;
  const graphql = endpoint === "graphql";
  const target =
    /^repos\/([^/]+)\/([^/]+)\/(issues|pulls|comments|commits\/[^/]+\/comments)(\/|$)/.exec(
      endpoint,
    );
  if (!graphql && !target) return null;
  for (const { v, typed } of fields) {
    const eq = String(v ?? "").indexOf("=");
    if (eq < 0) continue;
    const key = v.slice(0, eq);
    let text = v.slice(eq + 1);
    if (graphql ? key === "operationName" : !["title", "body"].includes(key))
      continue;
    if (typed && text.startsWith("@"))
      text = fileText(text.slice(1), ctx) ?? "";
    else text = wordText(text, ctx);
    texts.push({ where: `field ${key}`, text });
  }
  if (input) {
    const raw = fileText(input, ctx);
    if (raw != null) {
      let j = null;
      try {
        j = JSON.parse(raw);
      } catch {
        j = null;
      }
      if (j && typeof j === "object" && !graphql) {
        for (const k of ["title", "body"])
          if (typeof j[k] === "string")
            texts.push({ where: `input ${k}`, text: j[k] });
      } else texts.push({ where: `input ${input}`, text: raw });
    }
  }
  if (graphql && !texts.some((t) => /\bmutation\b/.test(t.text))) return null;
  const owner = target?.[1];
  const name = target?.[2];
  const named = owner && !owner.startsWith("{") && !name.startsWith("{");
  return {
    what: `gh api ${endpoint}`,
    repo: named ? `${owner}/${name}` : null,
    texts,
  };
}

export function phraseHits(texts, patterns, repo) {
  const allowed = repo ? [repo.replace(/[\s_-]+/g, "").toLowerCase()] : [];
  const hits = [];
  for (const { where, text } of texts)
    String(text ?? "")
      .split("\n")
      .forEach((line, i) => {
        for (const { index } of orgHitsWide(line, patterns, allowed)) {
          const m = new RegExp(patterns[index - 1].source, "i").exec(line);
          const phrase = (m ? m[0] : line.trim()).slice(0, 120);
          if (
            !hits.some(
              (h) =>
                h.where === where && h.line === i + 1 && h.phrase === phrase,
            )
          )
            hits.push({ where, line: i + 1, phrase });
        }
      });
  return hits;
}

function cacheFile(env) {
  const root =
    env.XDG_CACHE_HOME || (env.HOME ? path.join(env.HOME, ".cache") : "");
  return root ? path.join(root, "den", "repo-visibility.json") : "";
}

export function repoVisibility(repo, opts = {}) {
  const env = opts.env ?? process.env;
  const file = opts.cache ?? cacheFile(env);
  const minutes = opts.minutes ?? VISIBILITY_MINUTES;
  const now = (opts.now ?? Date.now)();
  let cache = {};
  try {
    cache = JSON.parse(fs.readFileSync(file, "utf-8")) ?? {};
  } catch {
    cache = {};
  }
  const key = repo.toLowerCase();
  const kept = cache[key];
  if (kept && typeof kept.at === "number" && now - kept.at < minutes * 60_000)
    return kept.visibility;
  const r = spawnSync("gh", ["api", `repos/${repo}`, "--jq", ".visibility"], {
    encoding: "utf-8",
    timeout: 5000,
    env,
  });
  const v = r.status === 0 ? String(r.stdout).trim().toLowerCase() : "";
  if (!["public", "private", "internal"].includes(v)) return null;
  if (file)
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify({ ...cache, [key]: { visibility: v, at: now } }),
        { mode: 0o600 },
      );
      fs.renameSync(tmp, file);
    } catch {
      /* empty */
    }
  return v;
}

export function looksLikeGhWrite(command) {
  const src = String(command ?? "");
  const cmds = Object.keys(WRITES)
    .map((k) => k.replace(" ", "\\s+"))
    .join("|");
  if (
    new RegExp(`\\bgh\\s+(?:(?:-R|--repo)\\s+\\S+\\s+)?(?:${cmds})\\b`).test(
      src,
    )
  )
    return true;
  return (
    /\bgh\s+(?:(?:-R|--repo)\s+\S+\s+)?api\b/.test(src) &&
    /(?:^|\s)(?:-X\s*|--method[=\s]+)(?:POST|PATCH|PUT)\b|(?:^|\s)(?:-[fF]|--field|--raw-field|--input)(?:[=\s]|$)/i.test(
      src,
    )
  );
}

export const PUBLIC_TEXT_FAILED =
  "Den couldn't check this gh write's text for names that stay out of public text, because its list of names can't be read. Nothing was sent. Tell the person that Den's names list needs fixing; read-only gh commands still work.";

export function publicTextMessage(write, repo, hits, visibility) {
  const lines = hits.map(
    (h) => `  - ${h.where}, line ${h.line}: "${h.phrase}"`,
  );
  return [
    `Den held \`${write.what}\` before it ran: ${repo ?? "its repo"} ${visibility === "public" ? "is public" : "may be public (its visibility isn't known)"}, and this text names something that stays out of public text:`,
    ...lines,
    `Write it with neutral words instead, such as ${NEUTRAL}, then run the command again. Nothing was sent.`,
  ].join("\n");
}

export function publicTextDecision(command, parse, opts = {}) {
  const env = opts.env ?? process.env;
  const src = String(command ?? "");
  if (!/\bgh\b/.test(src)) return null;
  const patterns = opts.patterns ?? orgPatterns(env);
  if (!patterns.length) return null;
  const pipelines = parse(src);
  const docs = heredocBodies(src);
  for (const stages of pipelines)
    for (let s = 0; s < stages.length; s++) {
      const st = stages[s];
      if (base(st.words[0] ?? "") !== "gh") continue;
      const ctx = {
        cwd: opts.cwd,
        home: env.HOME,
        stdin: () =>
          [
            ...docs,
            ...stages
              .slice(0, s)
              .flatMap((e) =>
                base(e.words[0]) === "cat"
                  ? e.words
                      .slice(1)
                      .map((f) => readText(f, opts.cwd, env.HOME) ?? f)
                  : e.words
                      .slice(1)
                      .map((w) =>
                        wordText(w, { cwd: opts.cwd, home: env.HOME }),
                      ),
              ),
            ...st.inputs.map((f) => readText(f, opts.cwd, env.HOME) ?? ""),
          ].join("\n"),
      };
      const w = ghWrite(st.words.slice(1), ctx);
      if (!w || !w.texts.length) continue;
      const repo = w.repo ?? cwdRepo(opts.cwd, env);
      const hits = phraseHits(w.texts, patterns, repo);
      if (!hits.length) continue;
      const vis = repo
        ? repoVisibility(repo, { env, ...opts.visibility })
        : null;
      if (vis === "private" || vis === "internal") continue;
      return publicTextMessage(w, repo, hits, vis);
    }
  return null;
}
