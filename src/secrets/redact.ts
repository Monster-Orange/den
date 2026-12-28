export const REDACTED = "[REDACTED]";

export function redactValues(
  text: string,
  values: readonly (string | undefined)[],
): string {
  let out = text;
  for (const v of values) if (v) out = out.split(v).join(REDACTED);
  return out;
}

export function containsValue(
  text: string,
  values: readonly (string | undefined)[],
): boolean {
  return values.some((v) => !!v && text.includes(v));
}

const PLAIN_SETTING = "after_context_tokens";
const PLAIN_VALUE = /^["']?(\d{1,12}|never)["']?$/;

const SECRET_KEY =
  "[\\w.-]{0,256}(?:password|passwd|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|credentials?|cookie|csrf)[\\w.-]{0,256}";

interface Pattern {
  name: string;
  re: RegExp;
  replace: string | ((...m: string[]) => string);
}

export const SECRET_PATTERNS: readonly Pattern[] = [
  {
    name: "private-key block",
    re: /-----BEGIN ([A-Z0-9 ]*)PRIVATE KEY-----[\s\S]*?-----END \1PRIVATE KEY-----/g,
    replace: (_m, kind) =>
      `-----BEGIN ${kind}PRIVATE KEY-----${REDACTED}-----END ${kind}PRIVATE KEY-----`,
  },
  {
    name: "private-key block (unterminated)",
    re: /-----BEGIN ([A-Z0-9 ]*)PRIVATE KEY-----(?![\s\S]*-----END)(?!\[REDACTED\])[\s\S]*$/g,
    replace: (_m, kind) => `-----BEGIN ${kind}PRIVATE KEY-----${REDACTED}`,
  },
  {
    name: "URL credentials",
    re: /\b([a-z][a-z0-9+.-]{0,63}:\/\/)([^\s:@/]+):([^\s@/]+)@/gi,
    replace: (_m, scheme, user, pass) =>
      pass === REDACTED ? _m : `${scheme}${user}:${REDACTED}@`,
  },
  {
    name: "bearer token",
    re: /\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{8,}/gi,
    replace: (_m, scheme) => `${scheme} ${REDACTED}`,
  },
  {
    name: "JWT",
    re: /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g,
    replace: REDACTED,
  },
  {
    name: "AWS access key id",
    re: /\b(?:AKIA|ASIA|AGPA|AIDA|AROA|ANPA|ANVA|AIPA)[A-Z0-9]{16}\b/g,
    replace: REDACTED,
  },
  {
    name: "well-known token prefix",
    re: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|[sr]k_(?:live|test)_[A-Za-z0-9]{10,}|sk-[A-Za-z0-9_-]{20,}|den_[a-z]{2}_[A-Za-z0-9_-]{20,}|ops_[A-Za-z0-9+/=_-]{20,})/g,
    replace: REDACTED,
  },
  {
    name: "key=value secret",
    re: new RegExp(
      `\\b(${SECRET_KEY})(["']?\\s*[:=]\\s*)(\\[REDACTED\\]|"[^"]*"|'[^']*'|[^\\s,;&'"}\\]]+)`,
      "gi",
    ),
    replace: (m, key, sep, value) => {
      if (key === PLAIN_SETTING && PLAIN_VALUE.test(value)) return m;
      const q = value[0] === '"' || value[0] === "'" ? value[0] : "";
      return `${key}${sep}${q}${REDACTED}${q}`;
    },
  },
];

export function redactSecrets(text: string): string {
  let out = text;
  for (const p of SECRET_PATTERNS) {
    const r = p.replace;
    out = typeof r === "string" ? out.replace(p.re, r) : out.replace(p.re, r);
  }
  return out;
}

export function safeLine(text: string): string {
  let out = "";
  for (const c of redactSecrets(text)) {
    const n = c.charCodeAt(0);
    out +=
      n < 32 || (n >= 127 && n <= 159) || n === 0x2028 || n === 0x2029
        ? " "
        : c;
  }
  return out;
}
