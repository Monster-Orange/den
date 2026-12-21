
export const ROUTE_DEFAULT = Object.freeze([
  "jest",
  "vitest",
  "tsc",
  "playwright",
  "npm test",
  "npm run test*",
  "node --test",
  "eslint",
  "npm run typecheck",
  "npm run lint*",
]);

export const WORKERS_FLAG = "--maxWorkers=${DEN_GATE_WORKERS:-1}";

const RUNNERS = new Set(["npx", "bunx", "pnpx"]);
const RUNNER_SUB = { pnpm: ["exec", "dlx"], yarn: ["exec", "dlx"] };

const SETS_WORKERS =
  /^(?:-w|-i|--runInBand|--maxWorkers|--max-workers|--maxThreads|--max-threads|--poolOptions\.)/;

const TAKES_WORKERS = new Set(["jest", "vitest"]);

const base = (w) => String(w).slice(String(w).lastIndexOf("/") + 1);

const COMPOUND = /[;&|`\n#]|\$\(|<\(|>\(|<</;
const FD_COPY = /\d*>&\d+|\d*<&\d+/g;

export function plainCommand(src) {
  return !COMPOUND.test(String(src).replace(FD_COPY, ""));
}

export const gatePrefix = (gate, kind) => `${gate} --kind ${kind} --`;

function programOf(words) {
  let i = 0;
  const w0 = base(words[0] ?? "");
  if (RUNNERS.has(w0)) {
    i = 1;
    while (i < words.length && words[i].startsWith("-")) i++;
  } else if (RUNNER_SUB[w0] && RUNNER_SUB[w0].includes(words[1])) i = 2;
  return i < words.length ? { name: base(words[i]), at: i } : null;
}

function gated(words) {
  for (let i = 0; i + 1 < words.length; i++)
    if (words[i] === "gate" && words[i + 1] === "run") return i <= 2;
  return false;
}

function matchEntry(words, programs) {
  const p = programOf(words);
  if (!p) return null;
  for (const e of programs) {
    const parts = String(e).trim().split(/\s+/);
    if (parts.length === 1) {
      if (p.name === parts[0]) return { entry: e, name: p.name, at: p.at };
      continue;
    }
    if (base(words[0] ?? "") !== parts[0]) continue;
    const rest = words.slice(1, parts.length);
    if (rest.length !== parts.length - 1) continue;
    const ok = parts.slice(1).every((x, k) => {
      const w = rest[k];
      if (x.endsWith("*")) return w.startsWith(x.slice(0, -1));
      return w === x;
    });
    if (ok) return { entry: e, name: parts.join(" "), at: 0 };
  }
  return null;
}

export function routeCommand(command, { gate, programs, parse }) {
  const src = String(command ?? "").trim();
  if (!gate || !programs || !programs.length || !src) return null;
  if (!plainCommand(src)) return null;
  let pipelines;
  try {
    pipelines = parse(src);
  } catch {
    return null;
  }
  if (pipelines.length !== 1 || pipelines[0].length !== 1) return null;
  const st = pipelines[0][0];
  if (st.background || gated(st.words)) return null;
  if (src.split(/\s+/)[0] !== st.words[0]) return null;
  const h = matchEntry(st.words, programs);
  if (!h) return null;
  const kind = h.name === "playwright" ? "browser" : "cpu";
  let text = src;
  if (
    TAKES_WORKERS.has(h.name) &&
    !st.words.slice(h.at + 1).some((w) => SETS_WORKERS.test(w))
  ) {
    const word = st.words[h.at];
    const re = new RegExp(
      `(^|\\s)(${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?=\\s|$)`,
      "g",
    );
    const found = [...src.matchAll(re)];
    if (found.length === 1) {
      const end = found[0].index + found[0][1].length + found[0][2].length;
      text = `${src.slice(0, end)} ${WORKERS_FLAG}${src.slice(end)}`;
    }
  }
  return {
    command: `${gatePrefix(gate, kind)} ${text}`,
    kind,
    program: h.entry,
  };
}

export function heavyProgram(command, { programs, parse }) {
  const src = String(command ?? "");
  if (!programs || !programs.length || !src.trim()) return null;
  let pipelines;
  try {
    pipelines = parse(src);
  } catch {
    return null;
  }
  let hit = null;
  for (const stages of pipelines)
    for (const st of stages) {
      if (gated(st.words)) return null;
      const m = matchEntry(st.words, programs);
      if (m && (!hit || m.name === "playwright")) hit = m;
    }
  return hit
    ? {
        program: hit.entry,
        kind: hit.name === "playwright" ? "browser" : "cpu",
      }
    : null;
}

const ON_WORDS = new Set(["1", "yes", "on", "true"]);
const OFF_WORDS = new Set(["0", "no", "off", "false"]);

export function onOff(x) {
  if (typeof x === "boolean") return x;
  if (typeof x === "number") return x === 1 ? true : x === 0 ? false : null;
  if (typeof x !== "string") return null;
  const t = x.trim().toLowerCase();
  return ON_WORDS.has(t) ? true : OFF_WORDS.has(t) ? false : null;
}
