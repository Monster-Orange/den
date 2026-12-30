export interface ServerAgentProblem {
  kind: "login" | "stopped";
  text: string;
}

const LINE_MAX = 200;
const LOGIN: Record<string, { exited: RegExp; alive: RegExp }> = {
  "den-claude": {
    exited:
      /please run \/login|not logged in|oauth error|invalid api key|select login method/i,
    alive: /select login method/i,
  },
};
const ALIVE = new Set(["running", "stopping"]);
const LINES_NOW = { alive: 8, exited: 4 };

const plain = (screen: string): string[] =>
  screen
    // eslint-disable-next-line no-control-regex
    .split(/\x1b\[[23]J|\x1bc/)
    .at(-1)!
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[\d*C/g, " ")
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "")
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter(Boolean);

export function problemOnScreen(
  state: string,
  screen: string | null,
  runtime: string | undefined,
): ServerAgentProblem | undefined {
  const lines = screen ? plain(screen) : [];
  const alive = ALIVE.has(state);
  const login = LOGIN[runtime ?? ""];
  const pattern = alive ? login?.alive : login?.exited;
  const asked = pattern
    ? lines
        .slice(-LINES_NOW[alive ? "alive" : "exited"])
        .reverse()
        .find((l) => pattern.test(l))
    : undefined;
  if (asked) return { kind: "login", text: asked.slice(0, LINE_MAX) };
  if (alive) return undefined;
  return { kind: "stopped", text: (lines.at(-1) ?? "").slice(0, LINE_MAX) };
}
