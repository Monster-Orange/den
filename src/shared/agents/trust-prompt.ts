export interface TrustPrompt {
  match: RegExp;
  accept: string;
  cursor?: string;
  yes?: RegExp;
  down?: string;
}

export interface ScreenPrompt {
  match: RegExp;
  afterMax?: number;
}

const TAIL = 2000;

export function plainTerminalText(s: string): string {
  return (
    s
      // eslint-disable-next-line no-control-regex
      .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
      // eslint-disable-next-line no-control-regex
      .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, " ")
      // eslint-disable-next-line no-control-regex
      .replace(/\x1b[@-_]/g, "")
      .replace(/\r/g, "")
  );
}

const CLEARS =
  // eslint-disable-next-line no-control-regex
  /\x1b\[[23]J|\x1bc|\x1b\[H(?:\x1b\[2K\x1b\[1B){9,}(?:\x1b\[2K)?\x1b\[H/g;

// eslint-disable-next-line no-control-regex
const ERASED_ROW = /\x1b\[2K/g;

const AFTER_MAX = 120;

export function trustPromptIn(
  output: string,
  tp: TrustPrompt | undefined,
): boolean {
  return promptOnScreen(output, tp);
}

export function promptOnScreen(
  output: string,
  tp: ScreenPrompt | undefined,
): boolean {
  if (!tp || !output) return false;
  const plain = lastScreen(output);
  const re = new RegExp(tp.match.source, tp.match.flags.replace("g", "") + "g");
  let m: RegExpExecArray | null = null;
  for (let x = re.exec(plain); x; x = re.exec(plain)) {
    m = x;
    if (x[0] === "") re.lastIndex++;
  }
  if (!m) return false;
  const after = plain.slice(m.index + m[0].length);
  return (
    after.replace(/[^\p{L}\p{N}]/gu, "").length <= (tp.afterMax ?? AFTER_MAX)
  );
}

function lastScreen(output: string): string {
  let raw = output.slice(-TAIL * 4);
  let last = -1;
  for (const m of raw.matchAll(CLEARS)) last = m.index + m[0].length;
  if (last >= 0) raw = raw.slice(last);
  return plainTerminalText(raw).slice(-TAIL);
}

export function trustAnswerKey(
  output: string,
  tp: TrustPrompt | undefined,
): "enter" | "down" | null {
  if (!tp || !trustPromptIn(output, tp)) return null;
  if (!tp.cursor || !tp.yes) return "enter";
  const plain = lastScreen(output);
  const at = plain.lastIndexOf(tp.cursor);
  if (at >= 0 && tp.yes.test(plain.slice(at + tp.cursor.length)))
    return "enter";
  return tp.down ? "down" : null;
}

export interface InputPrompt {
  match: RegExp;
  afterMax?: number;
}

const INPUT_AFTER_MAX = 400;

const SCREEN_ROWS = 60;

const DRAW_MAX = 64 * 1024;

const ANY_DIALOG = [
  /^[ \t]*(?:[│|][ \t]*)?(?:[❯›▶►→][ \t]*\d+|>[ \t]*1)[.)][ \t]/mu,
  /\b(?:Enter|Return) to (?:confirm|select|continue)\b/i,
  /\bEsc to cancel\b/i,
];

const TRY_HINT = /^Try"[^"]*"$/u;
const PROMPT_CHARS = "❯>›│";
const BORDER_CHARS = "─━═╭╮╰╯┌┐└┘│";

function faintAfter(params: string, was: boolean): boolean {
  const parts = params === "" ? [""] : params.split(";");
  const n = parts.map((p) => parseInt(p, 10) || 0);
  let faint = was;
  for (let k = 0; k < n.length; k++) {
    if (parts[k].includes(":")) {
      if (n[k] === 0) faint = false;
    } else if (n[k] === 0 || n[k] === 22) faint = false;
    else if (n[k] === 2) faint = true;
    else if (n[k] === 38 || n[k] === 48) k += n[k + 1] === 5 ? 2 : 4;
  }
  return faint;
}

export function screenText(
  output: string,
  o: { skipHint?: boolean } = {},
): string {
  let raw = output.slice(-DRAW_MAX);
  let faint = false;
  let last = -1;
  for (const m of raw.matchAll(CLEARS)) last = m.index + m[0].length;
  let height = SCREEN_ROWS;
  for (const m of output.matchAll(CLEARS))
    height = m[0].match(ERASED_ROW)?.length ?? height;
  if (last >= 0) raw = raw.slice(last);
  const lines: string[][] = [[]];
  let row = 0;
  let col = 0;
  const line = (): string[] => {
    while (lines.length <= row) lines.push([]);
    return lines[row];
  };
  const chars = Array.from(raw);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === "\x1b") {
      const next = chars[i + 1];
      if (next === "[") {
        let j = i + 2;
        let params = "";
        while (j < chars.length && /[0-?]/.test(chars[j])) params += chars[j++];
        while (j < chars.length && /[ -/]/.test(chars[j])) j++;
        const fin = chars[j] ?? "";
        i = j;
        if (/^[?<=>]/.test(params)) continue;
        const nums = params.split(";").map((p) => parseInt(p, 10));
        const n = nums[0] > 0 ? nums[0] : 1;
        const arg0 = Number.isFinite(nums[0]) ? nums[0] : 0;
        switch (fin) {
          case "A":
            row = Math.max(0, row - n);
            break;
          case "B":
            row += n;
            break;
          case "E":
            row += n;
            col = 0;
            break;
          case "F":
            row = Math.max(0, row - n);
            col = 0;
            break;
          case "C":
            col += n;
            break;
          case "D":
            col = Math.max(0, col - n);
            break;
          case "G":
            col = n - 1;
            break;
          case "H":
          case "f":
            row = Math.max(0, lines.length - height) + n - 1;
            col = (nums[1] > 0 ? nums[1] : 1) - 1;
            break;
          case "m":
            faint = faintAfter(params, faint);
            break;
          case "K": {
            const l = line();
            if (arg0 === 2) l.length = 0;
            else if (arg0 === 1)
              for (let x = 0; x <= col && x < l.length; x++) l[x] = " ";
            else l.length = Math.min(l.length, col);
            break;
          }
          case "J":
            if (arg0 === 0) {
              const l = line();
              l.length = Math.min(l.length, col);
              lines.length = row + 1;
            }
            break;
          default:
            break;
        }
        continue;
      }
      if (next === "]") {
        let j = i + 2;
        while (j < chars.length && chars[j] !== "\x07" && chars[j] !== "\x1b")
          j++;
        i = chars[j] === "\x1b" ? j + 1 : j;
        continue;
      }
      i += next === "(" || next === ")" ? 2 : 1;
      continue;
    }
    if (ch === "\n") {
      row++;
      line();
    } else if (ch === "\r") col = 0;
    else if (ch === "\b") col = Math.max(0, col - 1);
    else if (ch >= " " && ch !== "\x7f") {
      const l = line();
      while (l.length < col) l.push(" ");
      const mark =
        PROMPT_CHARS.includes(ch) &&
        l.every((c) => c === " " || PROMPT_CHARS.includes(c));
      l[col++] =
        o.skipHint && faint && !mark && !BORDER_CHARS.includes(ch) ? " " : ch;
    }
  }
  const out = lines.map((l) => l.join("").replace(/\s+$/u, ""));
  while (out.length && !out[out.length - 1]) out.pop();
  return out.slice(-height).join("\n");
}

export interface TypingScreen {
  inputPrompt?: InputPrompt;
  permissionPrompt?: ScreenPrompt;
  trustPrompt?: TrustPrompt;
}

export type TypingCheck = "ok" | "dialog" | "not_at_prompt";

const matches = (re: RegExp, text: string): boolean =>
  new RegExp(re.source, re.flags.replace("g", "")).test(text);

const answered = (output: string, rt: TypingScreen | undefined): boolean =>
  !!rt?.permissionPrompt && typingCheck(output, rt) === "ok";

export function dialogKindOnScreen(
  output: string,
  rt: TypingScreen | undefined,
): "trust" | "permission" | null {
  if (promptOnScreen(output, rt?.trustPrompt)) return "trust";
  const screen = screenText(output);
  if (promptOnScreen(output, rt?.permissionPrompt) && !answered(output, rt))
    return "permission";
  if (rt?.trustPrompt && matches(rt.trustPrompt.match, screen)) return "trust";
  if (rt?.permissionPrompt && matches(rt.permissionPrompt.match, screen))
    return "permission";
  return null;
}

const YES_NO =
  /(?:\[y\/n\]|\(y\/n\)|\(yes\/no[^)\n]{0,40}\))[ \t]*[?:]?[ \t]*$/iu;
const SECRET = /(?:password|passphrase)\b[^\n]{0,80}:[ \t]*$/iu;
const MARKED = /^[ \t]*(?:│[ \t]*)?[>❯›](?:[\t\p{Zs}]|│|$)/u;
const CHOSEN = /^[\s│]*❯[\t\p{Zs}]+[^\s│]/u;
const RADIO =
  /^[ \t]*(?:[│┃|][ \t]*)?(?:[❯›>][ \t]*)?(?:\d+[ \t]*)?(?:\([●○◉ x]\)|[◉○])/u;
const RADIO_NUMBERED = /^[ \t]*(?:[│┃|][ \t]*)?●[ \t]*\d+[.)]/u;
const CHOICE_BELOW = /^[ \t]*❯[\t\p{Zs}]+\S/u;
const UNBOXED_REACH = 4;
const OPTION_ABOVE = /^[ \t]{2,}[^\s⏺⎿]/u;
const ENDS_ASKING = /[?:][ \t]*$/u;
const BARE_MARK = /^[ \t│┃]*[>❯›][ \t│┃]*$/u;
const INPUT_LINE = /^[ \t]*(?:[│┃|][ \t]*)?[>❯›](?:[\t\p{Zs}]|[│┃|]|$)/u;
const MODE_MARK = /^[ \t]*(?:[│┃|][ \t]*)?[*!][\t\p{Zs}]/u;
const HALF_LINE = /^[ \t]*[▄▀]{3}/u;
const PLACEHOLDER = /Type your (?:message|shell command)/u;
const OWN_EDGES = /^[\s│┃|>❯›]+|[\s│┃|]+$/gu;
const OWN_LINE_MIN = 8;

const isQuestion = (line: string): boolean =>
  YES_NO.test(line) || SECRET.test(line);

function isOurs(line: string, own: string): boolean {
  const said = alnum(line);
  if (said.length >= OWN_LINE_MIN && alnum(own).includes(said)) return true;
  const bare = line.replace(OWN_EDGES, "");
  return !!bare && own.split("\n").some((l) => l.trim() === bare);
}

function lastLineAsks(lines: readonly string[], own: string): boolean {
  const full = lines.filter((l) => l.trim());
  if (BARE_MARK.test(full.at(-1) ?? "")) full.pop();
  const last = full.at(-1) ?? "";
  return ENDS_ASKING.test(last) && !MARKED.test(last) && !isOurs(last, own);
}

function endsInQuestion(screen: string, own: string): boolean {
  const lines = screen.split("\n");
  return (
    lastLineAsks(lines, own) ||
    lines
      .filter((l) => l.trim())
      .slice(-2)
      .some((l) => isQuestion(l) && !MARKED.test(l) && !isOurs(l, own))
  );
}

function isInputLine(
  lines: readonly string[],
  at: number,
  own: string,
): boolean {
  const l = lines[at]!;
  if (INPUT_LINE.test(l)) return !RADIO.test(l);
  if (!MODE_MARK.test(l)) return false;
  const above = lines[at - 1] ?? "";
  return (
    RULE_LINE.test(above) ||
    HALF_LINE.test(above) ||
    PLACEHOLDER.test(l) ||
    isOurs(l.replace(MODE_MARK, ""), own)
  );
}

function menuAtEnd(screen: string, own: string): boolean {
  const full = screen.split("\n").filter((l) => l.trim());
  let from = full.length;
  while (from > 0 && !isInputLine(full, from - 1, own)) from--;
  return full
    .slice(from)
    .some((l) => (RADIO.test(l) || RADIO_NUMBERED.test(l)) && !isOurs(l, own));
}

function asksBelow(lines: readonly string[], own: string): boolean {
  return (
    lastLineAsks(lines, own) ||
    lines.some((l) => isQuestion(l) || RADIO.test(l) || CHOICE_BELOW.test(l))
  );
}

function underOwnBox(screen: string, own: string): string[] | null {
  const typed = alnum(own);
  if (!typed) return null;
  const lines = screen.split("\n");
  for (let top = lines.length - 2; top >= 0; top--) {
    if (!RULE_LINE.test(lines[top]!) || !INPUT_LINE.test(lines[top + 1]!))
      continue;
    const end = lines.findIndex(
      (l, i) => i > top + 1 && /^[ \t]*[─━╰]/u.test(l),
    );
    if (end < 0) continue;
    const held = alnum(lines.slice(top + 1, end).join(""));
    return held && typed.startsWith(held) ? lines.slice(end + 1) : null;
  }
  return null;
}

function questionAroundPrompt(
  screen: string,
  m: RegExpExecArray,
  own: string,
): boolean {
  const at = m.index + (m[0].startsWith("\n") ? 1 : 0);
  const end = m.index + m[0].length;
  const above = screen.slice(0, at).trimEnd().split("\n").pop() ?? "";
  if (end < screen.length) {
    if (CHOSEN.test(m[0]) && OPTION_ABOVE.test(above)) return true;
    return asksBelow(
      screen
        .slice(end + 1)
        .split("\n")
        .slice(1),
      own,
    );
  }
  const empty = BARE_MARK.test(m[0].replace(/^\n/u, ""));
  return (
    isQuestion(above) ||
    (empty && ENDS_ASKING.test(above) && !isOurs(above, own)) ||
    CHOSEN.test(m[0]) ||
    screen
      .split("\n")
      .slice(-UNBOXED_REACH)
      .some((l) => RADIO.test(l))
  );
}

function lastMatch(screen: string, match: RegExp): RegExpExecArray | null {
  const re = new RegExp(match.source, match.flags.replace("g", "") + "g");
  let m: RegExpExecArray | null = null;
  for (let x = re.exec(screen); x; x = re.exec(screen)) {
    m = x;
    if (x[0] === "") re.lastIndex++;
  }
  return m;
}

function ruledBoxAt(screen: string, m: RegExpExecArray): number {
  const at = m.index + (m[0].startsWith("\n") ? 1 : 0);
  const top = screen.slice(0, at).trimEnd().split("\n").pop() ?? "";
  const under = screen.slice(m.index + m[0].length).split("\n")[1] ?? "";
  return RULE_LINE.test(top) && RULE_LINE.test(under)
    ? screen.lastIndexOf(top, at)
    : -1;
}

export function typingCheck(
  output: string,
  rt: TypingScreen | undefined,
  own = "",
): TypingCheck {
  const screen = screenText(output);
  const ip = rt?.inputPrompt;
  const m = ip ? lastMatch(screen, ip.match) : null;
  const box = m ? ruledBoxAt(screen, m) : -1;
  if (
    box < 0 &&
    (promptOnScreen(output, rt?.permissionPrompt) ||
      promptOnScreen(output, rt?.trustPrompt))
  )
    return "dialog";
  const live = screen.slice(Math.max(0, box));
  const theirs = [rt?.permissionPrompt?.match, rt?.trustPrompt?.match].filter(
    (x): x is RegExp => Boolean(x),
  );
  for (const re of [...theirs, ...ANY_DIALOG])
    if (new RegExp(re.source, re.flags.replace("g", "")).test(live))
      return "dialog";
  if (!ip) {
    if (menuAtEnd(screen, own) || endsInQuestion(screen, own)) return "dialog";
    return rt ? "ok" : "not_at_prompt";
  }
  const below = underOwnBox(screen, own);
  if (below) return asksBelow(below, "") ? "dialog" : "ok";
  if (dialogLine(output, rt) !== null) return "dialog";
  if (!m) {
    const radios = screen
      .split("\n")
      .slice(-UNBOXED_REACH)
      .some((l) => RADIO.test(l));
    return radios || endsInQuestion(screen, own) ? "dialog" : "not_at_prompt";
  }
  if (questionAroundPrompt(screen, m, own)) return "dialog";
  const after = screen.slice(m.index + m[0].length);
  return after.replace(/[^\p{L}\p{N}]/gu, "").length <=
    (ip.afterMax ?? INPUT_AFTER_MAX)
    ? "ok"
    : "not_at_prompt";
}

const ANY_MARK = /^[ \t]*(?:[│┃|][ \t]*)?[>❯›]/mu;

export function markOnScreen(output: string): boolean {
  return ANY_MARK.test(screenText(output));
}

const alnum = (s: string): string => s.replace(/[^\p{L}\p{N}]/gu, "");

const PROMPT_MARK = /(?:^|\n)[ \t]*(?:│[ \t]*)?[>❯](?![\t\p{Zs}]*\d+[.)])/gu;
const FOOTER_SLACK = 80;

export function footerLength(output: string): number {
  const screen = screenText(output);
  const last = [...screen.matchAll(PROMPT_MARK)].pop();
  return last ? alnum(screen.slice(last.index + last[0].length)).length : 0;
}

const BOX_OPENS = /(?:^|\n)[ \t]*[─━╭][^\n]*\n[ \t]*(?:│[ \t]*)?[>❯]/gu;
const BOX_CLOSES = /\n[ \t]*[─━╰]/u;
const PASTE_ALONE = /^[\s│|]*\[Pasted text #\d+(?: \+(\d+) lines)?\][\s│|]*$/u;

export function boxShowsPasteOf(screen: string, text: string): boolean {
  const top = [...screen.matchAll(BOX_OPENS)].pop();
  if (!top) return false;
  const box = screen.slice(top.index + top[0].length).split(BOX_CLOSES)[0]!;
  const more = PASTE_ALONE.exec(box)?.[1];
  return (
    PASTE_ALONE.test(box) &&
    Number(more ?? 0) === text.trimEnd().split(/\r\n|\r|\n/u).length - 1
  );
}

export function typedCheck(
  output: string,
  rt: TypingScreen | undefined,
  text: string,
  footer = 0,
): TypingCheck {
  const plain = typingCheck(output, rt, text);
  if (plain === "dialog") return "dialog";
  const screen = screenText(output);
  const tail = alnum(text).slice(-24);
  if (!tail) return plain;
  if (plain === "ok" && boxShowsPasteOf(screen, text)) return "ok";
  const seen = alnum(screen);
  const at = seen.lastIndexOf(tail);
  if (at < 0)
    return plain === "ok" && /\[Pasted [^\]\n]*\]/.test(screen)
      ? "ok"
      : "not_at_prompt";
  if (rt?.inputPrompt) {
    const mark = [...screen.matchAll(PROMPT_MARK)][0];
    if (!mark || alnum(screen.slice(0, mark.index)).length > at)
      return "not_at_prompt";
  }
  return seen.length - at - tail.length <= footer + FOOTER_SLACK
    ? "ok"
    : "not_at_prompt";
}

export function inputLineWords(
  output: string,
  rt: TypingScreen | undefined,
  skipHint = false,
): string | null {
  const ip = rt?.inputPrompt;
  if (!ip) return null;
  const screen = screenText(output, { skipHint });
  const re = new RegExp(ip.match.source, ip.match.flags.replace("g", "") + "g");
  let m: RegExpExecArray | null = null;
  for (let x = re.exec(screen); x; x = re.exec(screen)) {
    m = x;
    if (x[0] === "") re.lastIndex++;
  }
  if (!m) return null;
  const text = m[0].replace(/^[\s│]*[>❯]/u, "").replace(/│\s*$/u, "");
  const words = text.replace(/[\s\p{Zs}]/gu, "");
  return skipHint && TRY_HINT.test(words) ? "" : words;
}

export function inputLineEmpty(
  output: string,
  rt: TypingScreen | undefined,
): boolean {
  return inputLineWords(output, rt) === "";
}

export function inputLineBlank(
  output: string,
  rt: TypingScreen | undefined,
): boolean {
  return inputLineWords(output, rt, true) === "";
}

export function emptyPromptShown(
  output: string,
  rt: TypingScreen | undefined,
): boolean {
  const ip = rt?.inputPrompt;
  const screen = screenText(output);
  const box = ip ? lastMatch(screen, ip.match) : null;
  return (
    !!box &&
    ruledBoxAt(screen, box) >= 0 &&
    typingCheck(output, rt) === "ok" &&
    dialogKindOnScreen(output, rt) === null &&
    inputLineBlank(output, rt)
  );
}

const RULE_LINE = /^[ \t]*[╭┌]?[─━═]{3}/u;
const LINE_MAX = 120;

const CHOICE = /^([ \t]*(?:[│┃|][ \t]*)?)([❯›▶►→>])([ \t]+)(?=\S)/u;
const NUMBERED =
  /^[ \t]*(?:[│┃|][ \t]*)?(?:[❯›▶►→>][ \t]*)?\d{1,2}[.)][ \t]+\S/u;
const CHOICE_REACH = 6;
const CHOICE_TAIL = 8;

function lastSibling(lines: readonly string[], i: number): number {
  const m = CHOICE.exec(lines[i]);
  if (!m || RULE_LINE.test(lines[i - 1] ?? "")) return -1;
  if (NUMBERED.test(lines[i])) {
    let last = -1;
    const from = Math.max(0, i - CHOICE_REACH);
    for (let j = from; j <= i + CHOICE_REACH && j < lines.length; j++)
      if (j !== i && NUMBERED.test(lines[j])) last = Math.max(i, j);
    return last;
  }
  if (m[2] !== "❯" && m[2] !== "›") return -1;
  const column = m[0].length;
  const aligned = (line = "") =>
    /^[ \t│┃|]*$/u.test(line.slice(0, column)) && /\S/.test(line[column] ?? "");
  if (aligned(lines[i + 1])) return i + 1;
  return aligned(lines[i - 1]) ? i : -1;
}

function choiceListAt(lines: readonly string[]): number {
  for (let i = lines.length - 1; i >= 0; i--) {
    const last = lastSibling(lines, i);
    if (last < 0) continue;
    const below = lines.slice(last + 1).filter((l) => l.trim()).length;
    return below <= CHOICE_TAIL ? i : -1;
  }
  return -1;
}

const DIALOG_WORDS_MAX = 600;
const QUOTE_RULE = /^[\s│┃|]*[╌┄┈]{8,}[\s│┃|]*$/u;

function dialogBlock(
  output: string,
  rt: TypingScreen | undefined,
): { lines: string[]; from: number; mark: number } | null {
  const ip = rt?.inputPrompt;
  if (!ip) return null;
  const screen = screenText(output);
  const lines = screen.split("\n");
  const mark = choiceListAt(lines);
  if (mark < 0) return null;
  const at = lines.slice(0, mark).join("\n").length;
  const flags = [...new Set([...ip.match.flags, "g"])].join("");
  for (const m of screen.matchAll(new RegExp(ip.match.source, flags)))
    if (m.index >= at) return null;
  let from = mark - 1;
  while (from >= 0 && mark - from <= 30 && !RULE_LINE.test(lines[from])) from--;
  from = from >= 0 && RULE_LINE.test(lines[from]) ? from + 1 : mark - 12;
  return { lines, from: Math.max(0, from), mark };
}

const saidOn = (line: string): string => {
  const text = line.replace(/^[\s│┃|❯›>]+|[\s│┃|]+$/gu, "");
  return /[\p{L}\p{N}]/u.test(text) ? text : "";
};

export function dialogLine(
  output: string,
  rt: TypingScreen | undefined,
): string | null {
  const b = dialogBlock(output, rt);
  const first = b?.lines.slice(b.from).map(saidOn).find(Boolean);
  return first ? first.slice(0, LINE_MAX) : null;
}

export function dialogWords(
  output: string,
  rt: TypingScreen | undefined,
): string | null {
  const b = dialogBlock(output, rt);
  if (!b) return null;
  const said: string[] = [];
  let quoted = false;
  for (let at = b.from; at < b.lines.length; at++) {
    const line = b.lines[at]!;
    if (at > b.mark && !line.trim()) break;
    if (QUOTE_RULE.test(line)) {
      quoted = !quoted;
      continue;
    }
    const text = quoted ? "" : saidOn(line);
    if (text) said.push(text);
  }
  return said.length ? said.join(" · ").slice(0, DIALOG_WORDS_MAX) : null;
}
