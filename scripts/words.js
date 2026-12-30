import { execFileSync } from "node:child_process";


export const NEVER_SHOWN = {
  en: [
    ["team", /(?<!Den Hub for )\bteams?\b/i],
    ["tenant", /\btenants?\b/i],
    ["org", /\borg(?:s|anization|anizations)?\b/i],
    ["Den install", /\bden installs?\b/i],
    ["server", /\bservers?\b/i],
    ["workspace", /\bworkspaces?\b/i],
    ["space", /\bspaces?\b/i],
    ["user", /\busers?\b/i],
    ["account", /\baccounts?\b/i],
    ["bot", /\bbots?\b/i],
    ["session", /\bsessions?\b/i],
  ],
  es: [
    ["equipo", /\bequipos?\b/i],
    ["inquilino", /\binquilinos?\b/i],
    ["organización", /\borganizaci(?:ón|ones)\b/i],
    ["servidor", /\bservidor(?:es)?\b/i],
    ["espacio de trabajo", /\bespacios? de trabajo\b/i],
    ["usuario", /\busuari[oa]s?\b/i],
    ["cuenta", /\bcuentas?\b/i],
    ["bot", /\bbots?(?![\wÀ-ɏ])/i],
    ["sesión", /\bsesi(?:ón|ones)\b/i],
  ],
  ja: [
    ["チーム", /チーム/],
    ["テナント", /テナント/],
    ["組織", /組織/],
    ["サーバー", /サーバー?/],
    ["ワークスペース", /ワークスペース/],
    ["ユーザー", /ユーザー?/],
    ["アカウント", /アカウント/],
    ["ボット", /ボット/],
    ["セッション", /セッション/],
  ],
};

export const VENDOR_NAMES = [
  "Anthropic",
  "Claude Code",
  "Claude",
  "OpenAI",
  "ChatGPT",
  "Codex CLI",
  "Codex",
  "Google",
  "Gemini CLI",
  "Gemini",
  "xAI",
  "Grok Build",
  "Grok",
  "Antigravity CLI",
  "Antigravity",
];

const VENDOR = `(?:\\$?\\{[^{}]*\\}|\\b(?:${[...VENDOR_NAMES]
  .sort((a, b) => b.length - a.length)
  .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  .join("|")}))`;

const VENDOR_ACCOUNT = {
  en: new RegExp(`${VENDOR}\\s+[Aa]ccounts?\\b`, "g"),
  es: new RegExp(`\\bcuentas?\\s+de\\s+${VENDOR}`, "gi"),
  ja: new RegExp(`${VENDOR}\\s*アカウント`, "g"),
};

const COMMANDS =
  "org|orgs|sessions?|workspaces?|server-agent|team|account|users?";

export function withoutCode(text) {
  return (
    text
      .replace(
        new RegExp(
          `(?:\\bden|\\bacme|<cli>|\\{cli\\})\\s+(?:${COMMANDS})\\b`,
          "gi",
        ),
        " ",
      )
      .replace(
        /\s(?!(?:title|aria-label|placeholder|alt)\s*=)[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*')/gi,
        " ",
      )
      .replace(/`[^`]*`/g, " ")
      .replace(/\$?\{[^{}]*\}/g, " ")
      .replace(/<[\w ./|-]+>/g, " ")
      .replace(/(?<![\w-])--?[a-z][\w-]*/gi, " ")
      .replace(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g, " ")
      .replace(/\b[\w-]+(?:\.[\w-]+)+\b/g, " ")
      .replace(/(?:\/[\w.@:-]+)+\/?/g, " ")
      .replace(/\b\w+_\w+\b/g, " ")
      .replace(/\b[a-z]+[A-Z]\w*\b/g, " ")
      .replace(/\bMCP servers?\b/gi, " ")
  );
}

export function languageOf(text) {
  if (/[぀-ヿ一-鿿]/.test(text)) return "ja";
  if (/[ñáéíóú¿¡]|\b(?:el|la|los|las|una?|del|para|con|que)\b/i.test(text))
    return "es";
  return "en";
}

export const SIGN_IN_ES =
  /\b(?:inici[a-záéíóú]*|cerrar|cierre)(?: de)?(?: la)? sesi[oó]n(?:es)?\b|\bsesi[oó]n iniciada\b|\bla sesi[oó]n se mantiene\b/gi;

export function neverShownIn(text, lang = languageOf(text)) {
  let t = text;
  for (const re of Object.values(VENDOR_ACCOUNT)) t = t.replace(re, " ");
  t = withoutCode(t);
  if (lang === "es") t = t.replace(SIGN_IN_ES, " ");
  return NEVER_SHOWN[lang].filter(([, re]) => re.test(t)).map(([w]) => w);
}

export function proseIn(line) {
  const code = line.replace(/^\s*(?:\/\/|\*|\/\*|#).*$/, "");
  const out = [];
  const lit = /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g;
  for (const m of code.matchAll(lit)) {
    const s = (m[1] ?? m[2] ?? m[3] ?? "").replace(/\$\{[^{}]*\}/g, "{}");
    const w = s.replace(/\{\}/g, " ");
    if (/[A-Za-zÀ-ɏ]+\s+[A-Za-zÀ-ɏ]+/.test(w) || /[぀-ヿ一-鿿]{2}/.test(w))
      out.push(s);
  }
  return out;
}

export function movedLines(diff) {
  const removed = new Map();
  const added = new Map();
  let from = "";
  let to = "";
  const bump = (m, k) => m.set(k, (m.get(k) ?? 0) + 1);
  const bump2 = (m, k, n) => m.set(k, (m.get(k) ?? 0) + n);
  for (const raw of diff.split("\n")) {
    if (raw.startsWith("--- ")) {
      from = raw.slice(6);
      continue;
    }
    if (raw.startsWith("+++ ")) {
      to = raw.slice(6);
      continue;
    }
    if (raw.startsWith("diff --git ")) {
      const m = / a\/(.+) b\/(.+)$/.exec(raw);
      from = m?.[1] ?? "";
      to = m?.[2] ?? "";
      continue;
    }
    const line = raw.slice(1).trim();
    if (!line) continue;
    if (raw.startsWith("-")) bump(removed, `${from || to}\0${line}`);
    else if (raw.startsWith("+")) bump(added, `${to}\0${line}`);
  }
  const moved = new Set();
  const spare = new Map();
  for (const [k, r] of removed) {
    const left = r - (added.get(k) ?? 0);
    if (left > 0) bump2(spare, k.slice(k.indexOf("\0") + 1), left);
  }
  for (const [k, n] of added) {
    const r = removed.get(k) ?? 0;
    if (r >= n) {
      moved.add(k);
      continue;
    }
    const line = k.slice(k.indexOf("\0") + 1);
    const pool = spare.get(line) ?? 0;
    if (pool >= n - r) {
      spare.set(line, pool - (n - r));
      moved.add(k);
    }
  }
  return moved;
}

export function wordsOkCount(root = "src") {
  const out = execFileSync("git", ["grep", "-c", "words-ok:", "--", root], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    encoding: "utf-8",
  });
  return out
    .split("\n")
    .filter(Boolean)
    .reduce((n, l) => n + Number(l.slice(l.lastIndexOf(":") + 1)), 0);
}
