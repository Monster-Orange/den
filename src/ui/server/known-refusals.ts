export type HelpKind =
  | "limit"
  | "wait"
  | "setup"
  | "permission"
  | "known_issue";
export type HelpLang = "en" | "es" | "ja";

export interface HelpAction {
  label: string;
  href: string;
  primary?: boolean;
}

export interface Help {
  kind: HelpKind;
  title: string;
  line: string;
  actions: HelpAction[];
  retryAt?: string;
  issue?: string;
}

type Facts = Record<string, string | number>;
type Words = { title: string; line: string; actions: HelpAction[] };

interface Entry {
  kind: HelpKind;
  facts: (body: Record<string, unknown>) => Facts | null;
  words: Record<HelpLang, (f: Facts) => Words>;
}

const AGENTS_RUNNING = "/agents?state=running";
const AGENT_LIMIT = "/settings?q=agents.max_concurrent";
const CAP_MESSAGE =
  /^(\d+) agents? (?:is|are) running and agents\.max_concurrent is (\d+)$/;

function plainName(v: unknown): string {
  if (typeof v !== "string") return "";
  const t = v
    .replace(/[<>&"'`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > 40 ? `${t.slice(0, 39)}…` : t;
}

const upFirst = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export const KNOWN_REFUSALS: Record<string, Entry> = {
  cap: {
    kind: "limit",
    facts: (body) => {
      const m = CAP_MESSAGE.exec(String(body.error ?? ""));
      if (!m) return null;
      const subject = plainName(body.subject);
      return {
        live: Number(m[1]),
        limit: Number(m[2]),
        ...(subject ? { subject } : {}),
      };
    },
    words: {
      en: (f) => ({
        title: `${f.live} agent${f.live === 1 ? " is" : "s are"} running, the most allowed`,
        line: `${f.subject ? upFirst(String(f.subject)) : "It"} didn't start. Stop an agent, or raise the limit.`,
        actions: [
          { label: "See running agents", href: AGENTS_RUNNING },
          { label: "Change the agent limit", href: AGENT_LIMIT, primary: true },
        ],
      }),
      es: (f) => ({
        title: `Hay ${f.live} agente${f.live === 1 ? "" : "s"} en marcha, el máximo permitido`,
        line: `${f.subject ? `${upFirst(String(f.subject))} no se inició.` : "No se inició."} Detén un agente o sube el límite.`,
        actions: [
          { label: "Ver los agentes en marcha", href: AGENTS_RUNNING },
          {
            label: "Cambiar el límite de agentes",
            href: AGENT_LIMIT,
            primary: true,
          },
        ],
      }),
      ja: (f) => ({
        title: `実行中のエージェントは${f.live}件で、上限に達しています`,
        line: `${f.subject ? `${f.subject}を` : ""}開始できませんでした。エージェントを止めるか、上限を上げてください。`,
        actions: [
          { label: "実行中のエージェントを見る", href: AGENTS_RUNNING },
          {
            label: "エージェントの上限を変更",
            href: AGENT_LIMIT,
            primary: true,
          },
        ],
      }),
    },
  },
};

export function helpFor(
  code: string,
  body: Record<string, unknown>,
  lang: HelpLang,
): Help | null {
  const entry = Object.prototype.hasOwnProperty.call(KNOWN_REFUSALS, code)
    ? KNOWN_REFUSALS[code]
    : undefined;
  if (!entry) return null;
  const facts = entry.facts(body);
  if (!facts) return null;
  const w = entry.words[lang](facts);
  return { kind: entry.kind, ...w };
}

export function helpLangOf(accept: string | undefined): HelpLang {
  const first = (accept ?? "").split(",")[0]?.trim().toLowerCase() ?? "";
  return first.startsWith("es") ? "es" : first.startsWith("ja") ? "ja" : "en";
}
