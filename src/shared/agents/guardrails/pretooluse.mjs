#!/usr/bin/env node
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ROUTE_DEFAULT,
  heavyProgram,
  onOff,
  routeCommand,
} from "./gate-route.mjs";
import { ruleCouldMatch } from "./permission-rules.mjs";
import {
  PUBLIC_TEXT_FAILED,
  looksLikeGhWrite,
  publicTextDecision,
} from "./public-text.mjs";
import { linkedModulesReason } from "./linked-modules.mjs";
import {
  apiOnlyDecision,
  apiOnlyMessage,
  audit,
  loadRules,
} from "./api-only.mjs";

export const LARGE_BYTES = 256 * 1024;

const READ_HINT =
  "Read a slice instead: `tail -n 100 <file>`, `grep -n <pattern> <file>`, " +
  "or a Read with offset and limit. To go through all of it, hand it to a " +
  "subagent and ask it for the conclusion.";

const SLEEP_HINT =
  "Waiting with sleep is polling. Run the long command with " +
  "run_in_background (you are told when it ends), or use a wait primitive " +
  "(the Monitor tool with an until-condition, or the command's own --wait). " +
  "Do not loop on sleep.";

const ENV_VALUE_OPTS = new Set([
  "-u",
  "--unset",
  "-C",
  "--chdir",
  "-S",
  "--split-string",
  "-P",
]);

function envCommand(args) {
  for (let j = 0; j < args.length; j++) {
    const a = args[j];
    if (a === "--") return args.slice(j + 1);
    const split =
      a === "-S" || a === "--split-string"
        ? [args[j + 1] ?? "", j + 2]
        : /^(?:-S|--split-string=)/.test(a)
          ? [a.replace(/^(?:-S|--split-string=)/, ""), j + 1]
          : null;
    if (split)
      return envCommand([
        ...split[0].split(/\s+/).filter(Boolean),
        ...args.slice(split[1]),
      ]);
    if (ENV_VALUE_OPTS.has(a)) {
      j++;
      continue;
    }
    if (a.startsWith("-")) continue;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(a)) continue;
    return args.slice(j);
  }
  return [];
}

const WRAPPER_VALUE_OPTS = {
  nice: new Set(["-n", "--adjustment"]),
  timeout: new Set(["-s", "--signal", "-k", "--kill-after"]),
  stdbuf: new Set(["-i", "-o", "-e", "--input", "--output", "--error"]),
};

const XARGS_VALUE_OPTS = new Set([
  "-n",
  "-I",
  "-J",
  "-L",
  "-P",
  "-s",
  "-d",
  "-E",
  "-a",
  "-R",
  "-S",
  "--max-args",
  "--max-procs",
  "--max-chars",
  "--delimiter",
  "--arg-file",
]);

function unwrapXargs(w) {
  let repl = null;
  let j = 1;
  while (j < w.length && w[j].startsWith("-") && w[j] !== "-") {
    const a = w[j];
    if (a === "--") {
      j++;
      break;
    }
    if (a === "-I" || a === "-J") repl = w[j + 1] ?? null;
    else if (a === "-i" || a === "--replace") repl = "{}";
    else if (/^-[iIJ]./.test(a)) repl = a.slice(2);
    else if (a.startsWith("--replace=")) repl = a.slice("--replace=".length);
    if (XARGS_VALUE_OPTS.has(a)) j++;
    j++;
  }
  const [cmd, ...rest] = w.slice(j);
  if (cmd === undefined) return [];
  if (repl !== null && cmd.includes(repl)) return ["printenv"];
  return [cmd, ...(repl === null ? rest : rest.filter((x) => x !== repl))];
}

function unwrapWrapper(w) {
  const name = base(w[0] ?? "");
  if (name === "xargs") return unwrapXargs(w);
  const opts = WRAPPER_VALUE_OPTS[name];
  if (!opts) return null;
  let j = 1;
  while (j < w.length && w[j].startsWith("-") && w[j] !== "-") {
    if (w[j] === "--") {
      j++;
      break;
    }
    if (opts.has(w[j])) j++;
    j++;
  }
  if (name === "timeout") j++;
  return w.slice(j);
}

const operands = (args) =>
  args.filter((a) => !a.startsWith("-") && !a.startsWith("+"));

function dumpsEnv(words) {
  let w = words;
  for (;;) {
    if (w.length && (base(w[0]) === "sudo" || base(w[0]) === "doas")) {
      w = w.slice(1);
      while (w.length && w[0].startsWith("-")) w = w.slice(1);
    } else if (w[0] === "builtin") w = w.slice(1);
    else {
      const inner = unwrapWrapper(w);
      if (!inner) break;
      w = inner;
    }
  }
  const cmd = base(w[0] ?? "");
  const args = w.slice(1);
  if (cmd === "env") {
    const inner = envCommand(args);
    return inner.length === 0 || dumpsEnv(inner);
  }
  if (cmd === "printenv") return true;
  if (cmd === "set") return args.length === 0;
  if (cmd === "export") return operands(args).length === 0;
  if (cmd === "declare" || cmd === "typeset") {
    if (args.some((a) => /^-[a-zA-Z]*[fF]/.test(a))) return false;
    const names = operands(args);
    if (names.some((a) => a.includes("="))) return false;
    return names.length === 0 || args.some((a) => /^-[a-zA-Z]*p/.test(a));
  }
  if (["sh", "bash", "zsh", "dash", "ksh"].includes(cmd)) {
    const c = args.indexOf("-c");
    if (c >= 0 && args[c + 1] !== undefined) return printsEnv(args[c + 1]);
  }
  return false;
}

export function printsEnv(command) {
  try {
    return parseShell(String(command ?? "")).some((p) =>
      p.some((st) => dumpsEnv(st.words)),
    );
  } catch {
    return false;
  }
}

const GRAMMAR = new Set([
  "do",
  "then",
  "else",
  "elif",
  "while",
  "until",
  "if",
  "!",
  "{",
  "}",
]);

const OUT_REDIRECT = /^(\d*|&)>>?&?$/;

export const STATUS_MARK = "\\036den-status:";

export function envMaskCommand(command, masker) {
  const src = String(command ?? "");
  let pipelines;
  try {
    pipelines = parseShell(src);
  } catch {
    return null;
  }
  const edits = [];
  for (const stages of pipelines)
    for (const st of stages) {
      if (!dumpsEnv(st.words) || !st.spans?.length) continue;
      let k = 0;
      while (k < st.raw.length && GRAMMAR.has(st.raw[k])) k++;
      const run = [];
      const out = [];
      for (let j = k; j < st.raw.length; j++) {
        const text = src.slice(st.spans[j][0], st.spans[j][1]);
        if (OUT_REDIRECT.test(st.raw[j])) {
          out.push(text);
          if (st.spans[j + 1]) {
            out.push(src.slice(st.spans[j + 1][0], st.spans[j + 1][1]));
            j++;
          }
        } else run.push(text);
      }
      if (!run.length) continue;
      edits.push({
        from: st.spans[k][0],
        to: st.spans[st.spans.length - 1][1],
        text: `{ ${run.join(" ")}; printf '${STATUS_MARK}%d' "$?"; } | ${masker}${out.length ? ` ${out.join(" ")}` : ""}`,
      });
    }
  if (!edits.length) return null;
  let r = src;
  for (const e of edits.sort((x, y) => y.from - x.from))
    r = r.slice(0, e.from) + e.text + r.slice(e.to);
  return r;
}

export function maskerCommand(argv = process.argv, node = process.execPath) {
  const names = arg("--env-mask", argv);
  const values = arg("--env-mask-values", argv);
  const file = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "env-mask.mjs",
  );
  return [
    word(node),
    word(file),
    ...(names === null ? [] : ["--names", word(names)]),
    ...(values === null ? [] : ["--values", word(values)]),
  ].join(" ");
}

export function envMaskRewrite(input, argv = process.argv) {
  if (!input || typeof input !== "object" || input.tool_name !== "Bash")
    return null;
  const ti =
    input.tool_input && typeof input.tool_input === "object"
      ? input.tool_input
      : null;
  if (!ti || typeof ti.command !== "string") return null;
  const c = envMaskCommand(ti.command, maskerCommand(argv));
  return c === null ? null : { ...ti, command: c };
}

export function isLogPath(p) {
  const s = String(p).replace(/\\/g, "/");
  const base = s.slice(s.lastIndexOf("/") + 1);
  if (/\.log(\.\d+)?$/i.test(base)) return true;
  if (!/\.jsonl$/i.test(base)) return false;
  if (/(^|\/)\.dev-metrics\//.test(s)) return true;
  return /(^|\/)\.claude\/projects\//.test(s);
}

function sizeOf(p, cwd, home) {
  try {
    let f = String(p);
    if (home && (f === "~" || f.startsWith("~/")))
      f = path.join(home, f.slice(1));
    const st = fs.statSync(path.resolve(cwd || ".", f));
    return st.isFile() ? st.size : -1;
  } catch {
    return -1;
  }
}

export function wholeReadReason(p, cwd, home) {
  if (isLogPath(p)) return "a log";
  const n = sizeOf(p, cwd, home);
  if (n > LARGE_BYTES) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return null;
}

export function parseShell(src) {
  const pipelines = [];
  let stages = [];
  let words = [];
  let spans = [];
  let word = "";
  let inWord = false;
  let wordStart = 0;
  const heredocs = [];

  const endWord = () => {
    if (inWord) {
      words.push(word);
      spans.push([wordStart, i]);
    }
    word = "";
    inWord = false;
  };
  const begin = () => {
    if (!inWord) wordStart = i;
  };
  const endStage = () => {
    endWord();
    if (words.length) stages.push({ ...stage(words), raw: words, spans });
    words = [];
    spans = [];
  };
  const endPipeline = (background = false) => {
    endStage();
    if (stages.length) {
      if (background) stages[stages.length - 1].background = true;
      pipelines.push(stages);
    }
    stages = [];
  };

  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "\\" && i + 1 < src.length) {
      if (src[i + 1] !== "\n") begin();
      if (src[i + 1] !== "\n") word += src[i + 1];
      inWord = inWord || src[i + 1] !== "\n";
      i += 2;
      continue;
    }
    if (c === "'") {
      begin();
      const j = src.indexOf("'", i + 1);
      const end = j < 0 ? src.length : j;
      word += src.slice(i + 1, end);
      inWord = true;
      i = end + 1;
      continue;
    }
    if (c === '"') {
      begin();
      let j = i + 1;
      while (j < src.length && src[j] !== '"') {
        if (src[j] === "\\" && j + 1 < src.length) {
          word += src[j + 1];
          j += 2;
        } else word += src[j++];
      }
      inWord = true;
      i = j + 1;
      continue;
    }
    if (c === "$" && src[i + 1] === "(") {
      begin();
      let depth = 0;
      let j = i + 1;
      for (; j < src.length; j++) {
        if (src[j] === "(") depth++;
        else if (src[j] === ")" && --depth === 0) break;
      }
      word += src.slice(i, j + 1);
      inWord = true;
      i = j + 1;
      continue;
    }
    if (c === "`") {
      begin();
      const j = src.indexOf("`", i + 1);
      const end = j < 0 ? src.length : j;
      word += src.slice(i, end + 1);
      inWord = true;
      i = end + 1;
      continue;
    }
    if (c === "#" && !inWord) {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (c === "\n") {
      endPipeline();
      i++;
      while (heredocs.length) {
        const delim = heredocs.shift();
        for (;;) {
          if (i >= src.length) break;
          const nl = src.indexOf("\n", i);
          const line = src.slice(i, nl < 0 ? src.length : nl);
          i = nl < 0 ? src.length : nl + 1;
          if (line.replace(/^\t+/, "") === delim) break;
        }
      }
      continue;
    }
    if (c === " " || c === "\t") {
      endWord();
      i++;
      continue;
    }
    if (c === "<" && src[i + 1] === "<" && src[i + 2] === "<") {
      endWord();
      words.push("<<<");
      spans.push([i, i + 3]);
      i += 3;
      continue;
    }
    if (c === "<" && src[i + 1] === "<" && src[i + 2] !== "<") {
      endWord();
      let j = i + 2;
      if (src[j] === "-") j++;
      while (src[j] === " " || src[j] === "\t") j++;
      let d = "";
      while (j < src.length && !/[\s;&|<>()]/.test(src[j])) d += src[j++];
      heredocs.push(d.replace(/['"\\]/g, ""));
      words.push("<<");
      spans.push([i, j]);
      i = j;
      continue;
    }
    if (c === "&" && src[i + 1] === "&") {
      endPipeline();
      i += 2;
      continue;
    }
    if (c === "|" && src[i + 1] === "|") {
      endPipeline();
      i += 2;
      continue;
    }
    if (c === "&" && src[i + 1] === ">") {
      endWord();
      words.push(src[i + 2] === ">" ? "&>>" : "&>");
      spans.push([i, i + (src[i + 2] === ">" ? 3 : 2)]);
      i += src[i + 2] === ">" ? 3 : 2;
      continue;
    }
    if (c === "|") {
      endStage();
      i += src[i + 1] === "&" ? 2 : 1;
      continue;
    }
    if (c === "&") {
      endPipeline(true);
      i++;
      continue;
    }
    if (c === ";" || c === "(" || c === ")") {
      endPipeline();
      i++;
      continue;
    }
    if (c === ">" || c === "<") {
      const fd = inWord && /^\d+$/.test(word) ? word : "";
      const opStart = fd ? wordStart : i;
      if (fd) {
        word = "";
        inWord = false;
      } else endWord();
      let op = fd + c;
      let j = i + 1;
      if (src[j] === ">" || src[j] === "&") op += src[j++];
      words.push(op);
      spans.push([opStart, j]);
      i = j;
      continue;
    }
    begin();
    word += c;
    inWord = true;
    i++;
  }
  endPipeline();
  return pipelines;
}

const PREFIX = new Set([
  "do",
  "then",
  "else",
  "elif",
  "while",
  "until",
  "if",
  "!",
  "{",
  "}",
  "time",
  "exec",
  "command",
  "nohup",
]);

function stage(raw) {
  let k = 0;
  const assigns = [];
  while (
    k < raw.length &&
    (PREFIX.has(raw[k]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(raw[k]))
  ) {
    if (!PREFIX.has(raw[k])) assigns.push(raw[k]);
    k++;
  }
  const words = [];
  const inputs = [];
  let stdoutRedirected = false;
  for (let j = k; j < raw.length; j++) {
    const w = raw[j];
    const r = /^(\d*|&)>>?(&?)$/.exec(w);
    if (r) {
      const toFd = r[2] === "&" && /^\d+$/.test(raw[j + 1] ?? "");
      if ((r[1] === "" || r[1] === "1" || r[1] === "&") && !toFd)
        stdoutRedirected = true;
      j++;
      continue;
    }
    if (w === "<") {
      if (raw[j + 1] !== undefined) inputs.push(raw[j + 1]);
      j++;
      continue;
    }
    if (w === "<<" || w === "<<<") {
      j++;
      continue;
    }
    words.push(w);
  }
  return { words, inputs, stdoutRedirected, background: false, assigns };
}

const base = (w) => String(w).slice(String(w).lastIndexOf("/") + 1);

function tailReadsAll(args) {
  for (let j = 0; j < args.length; j++) {
    const a = args[j];
    if (/^\+\d+$/.test(a)) return true;
    if (/^-[nc]\+\d+$/.test(a) || /^--(lines|bytes)=\+\d+$/.test(a))
      return true;
    if (
      (a === "-n" || a === "-c" || a === "--lines" || a === "--bytes") &&
      /^\+\d+$/.test(args[j + 1] ?? "")
    )
      return true;
  }
  return false;
}

function fileArgs(cmd, args) {
  const out = [];
  for (let j = 0; j < args.length; j++) {
    const a = args[j];
    if (a === "--") {
      out.push(...args.slice(j + 1));
      break;
    }
    if (a === "-") continue;
    if (a.startsWith("-") || (cmd === "tail" && /^\+\d+$/.test(a))) {
      if (cmd === "tail" && (a === "-n" || a === "-c")) j++;
      continue;
    }
    out.push(a);
  }
  return out;
}

export function bashDecision(command, opts = {}) {
  const { cwd, home, background } = opts;
  let pipelines;
  try {
    pipelines = parseShell(String(command ?? ""));
  } catch {
    return null;
  }
  const linked = linkedModulesReason(command, parseShell, { cwd, home });
  if (linked) return linked;
  for (const stages of pipelines)
    for (let s = 0; s < stages.length; s++) {
      const st = stages[s];
      const cmd = base(st.words[0] ?? "");
      const args = st.words.slice(1);
      if (cmd === "sleep" && args.length && !background && !st.background)
        return `Den blocked \`sleep ${args.join(" ")}\`. ${SLEEP_HINT}`;
      if (cmd !== "cat" && cmd !== "less" && cmd !== "tail") continue;
      if (s < stages.length - 1 || st.stdoutRedirected) continue;
      if (cmd === "tail" && !tailReadsAll(args)) continue;
      for (const f of [...fileArgs(cmd, args), ...st.inputs]) {
        const why = wholeReadReason(f, cwd, home);
        if (why)
          return `Den blocked \`${[cmd, ...args].join(" ")}\`: it reads all of ${f} (${why}) into the conversation. ${READ_HINT}`;
      }
    }
  return null;
}

export function decide(input, env = process.env) {
  if (!input || typeof input !== "object") return null;
  const ti =
    input.tool_input && typeof input.tool_input === "object"
      ? input.tool_input
      : {};
  const cwd = typeof input.cwd === "string" ? input.cwd : process.cwd();
  const home = env.HOME;
  if (input.tool_name === "Read") {
    if (ti.limit !== undefined && ti.limit !== null) return null;
    if (typeof ti.file_path !== "string") return null;
    const why = wholeReadReason(ti.file_path, cwd, home);
    return why
      ? `Den blocked a Read of all of ${ti.file_path} (${why}). ${READ_HINT}`
      : null;
  }
  if (input.tool_name === "Bash")
    return bashDecision(ti.command, {
      cwd,
      home,
      background: ti.run_in_background === true,
    });
  return null;
}

const word = (s) =>
  s !== "" && /^[A-Za-z0-9_@%+=:,./-]+$/.test(s)
    ? s
    : `'${String(s).replace(/'/g, `'\\''`)}'`;

export function routeSettings(file) {
  try {
    const j = JSON.parse(fs.readFileSync(file, "utf-8"));
    const list =
      typeof j.route_commands === "string"
        ? j.route_commands.split(",")
        : Array.isArray(j.route_commands)
          ? j.route_commands
          : null;
    const programs = list
      ?.filter((x) => typeof x === "string")
      .map((x) => x.trim())
      .filter(Boolean);
    return {
      on: onOff(j.route_agents) ?? true,
      programs: programs && programs.length ? programs : ROUTE_DEFAULT,
    };
  } catch {
    return { on: true, programs: ROUTE_DEFAULT };
  }
}

export function gateDecision(input, cli, settingsFile, rules = {}) {
  if (!cli || input?.tool_name !== "Bash") return null;
  const ti =
    input.tool_input && typeof input.tool_input === "object"
      ? input.tool_input
      : null;
  if (!ti || typeof ti.command !== "string") return null;
  const s = routeSettings(settingsFile);
  const r = s.on
    ? routeCommand(ti.command, {
        gate: `${word(cli)} gate run`,
        programs: s.programs,
        parse: parseShell,
      })
    : null;
  if (
    r &&
    !ruleCouldMatch(ti.command.trim(), parseShell(ti.command)[0][0].words, {
      cwd: typeof input.cwd === "string" ? input.cwd : process.cwd(),
      env: process.env,
      platform: process.platform,
      ...rules,
    })
  )
    return { input: { ...ti, command: r.command } };
  const h = heavyProgram(ti.command, {
    programs: s.programs,
    parse: parseShell,
  });
  return h ? { outside: h } : null;
}

export function gateRewrite(input, cli, settingsFile) {
  return gateDecision(input, cli, settingsFile)?.input ?? null;
}

export function recordOutside(settingsFile, outside, env = process.env) {
  if (!settingsFile) return;
  try {
    const dir = path.dirname(settingsFile);
    fs.mkdirSync(dir, { recursive: true });
    const who =
      String(env.DEN_AGENT ?? "")
        .trim()
        .slice(0, 120) || "an agent";
    const row = {
      at: new Date().toISOString(),
      event: "outside",
      id: "outside",
      kind: outside.kind,
      who,
      label: String(outside.program).slice(0, 60),
    };
    fs.appendFileSync(
      path.join(dir, "events.jsonl"),
      JSON.stringify(row) + "\n",
    );
  } catch {
    /* empty */
  }
}

function arg(name, argv = process.argv) {
  const i = argv.indexOf(name);
  return i > 0 && argv[i + 1] !== undefined ? argv[i + 1] : null;
}

function visibilityArgs() {
  const m = Number(arg("--visibility-minutes"));
  return arg("--visibility-minutes") !== null && Number.isFinite(m) && m >= 0
    ? { minutes: m }
    : {};
}

async function main() {
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  let reason = null;
  try {
    const input = JSON.parse(text);
    const rules = loadRules(arg("--api-only"));
    if (rules) {
      const r = apiOnlyDecision(
        input,
        rules,
        {
          cwd: typeof input.cwd === "string" ? input.cwd : process.cwd(),
          home: process.env.HOME,
          env: process.env,
        },
        parseShell,
      );
      if (r) {
        audit(arg("--audit"), r, input);
        reason = apiOnlyMessage(r);
      }
    }
    if (!reason && input.tool_name === "Bash") {
      const command = input.tool_input?.command;
      try {
        reason = publicTextDecision(command, parseShell, {
          cwd: typeof input.cwd === "string" ? input.cwd : process.cwd(),
          visibility: visibilityArgs(),
        });
      } catch {
        reason = looksLikeGhWrite(command) ? PUBLIC_TEXT_FAILED : null;
      }
    }
    if (!process.argv.includes("--no-guardrails")) reason ??= decide(input);
  } catch {
    reason = null;
  }
  if (reason) {
    process.stderr.write(`${reason}\n`);
    process.exit(2);
  }
  let masked = null;
  try {
    if (!process.argv.includes("--no-env-guard"))
      masked = envMaskRewrite(JSON.parse(text));
  } catch {
    masked = null;
  }
  let decision = null;
  try {
    if (!process.argv.includes("--no-guardrails")) {
      const parsed = JSON.parse(text);
      decision = gateDecision(
        masked ? { ...parsed, tool_input: masked } : parsed,
        arg("--gate"),
        arg("--gate-settings"),
        {
          launch: arg("--launch-settings"),
          managedDirs: [arg("--managed-dir")].filter(Boolean),
          preferenceDirs: [arg("--preferences-dir")].filter(Boolean),
        },
      );
    }
  } catch {
    decision = null;
  }
  const updated = decision?.input ?? masked;
  if (updated)
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          updatedInput: updated,
        },
      }),
    );
  if (decision?.outside)
    recordOutside(arg("--gate-settings"), decision.outside);
  process.exit(0);
}

function isMain() {
  try {
    return (
      !!process.argv[1] &&
      fs.realpathSync(process.argv[1]) ===
        fs.realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
}
if (isMain()) main().catch(() => process.exit(0));
