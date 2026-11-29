
interface Draft {
  chars: number;
  since: number;
  lastKeyAt: number;
  last: string;
  paste: boolean;
}

const drafts = new Map<string, Draft>();
const ESC = "\x1b";

const tails = new Map<string, { text: string; at: number }>();
const TAIL_MS = 500;
const TAIL_MAX = 256;

export function draftPending(sessionId: string): boolean {
  const d = drafts.get(sessionId);
  return Boolean(d && (d.chars > 0 || d.paste));
}

export function draftSince(sessionId: string): number | undefined {
  return draftPending(sessionId) ? drafts.get(sessionId)!.since : undefined;
}

export const ECHO_MS = 500;

export function clearDraftSeenEmpty(
  sessionId: string,
  readAt: number,
): boolean {
  const d = drafts.get(sessionId);
  if (!d || !draftPending(sessionId)) return true;
  if (d.lastKeyAt > readAt - ECHO_MS) return false;
  clearDraft(sessionId);
  return true;
}

export function clearDraft(sessionId: string): void {
  drafts.delete(sessionId);
  tails.delete(sessionId);
}

export function noteInput(sessionId: string, bytes: Buffer): void {
  const now = Date.now();
  const tail = tails.get(sessionId);
  tails.delete(sessionId);
  const s =
    (tail && now - tail.at <= TAIL_MS ? tail.text : "") +
    bytes.toString("utf-8");
  let d = drafts.get(sessionId);
  const draft = (): Draft => {
    if (!d) {
      d = { chars: 0, since: now, lastKeyAt: now, last: "", paste: false };
      drafts.set(sessionId, d);
    }
    return d;
  };
  const chars = Array.from(s);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === ESC) {
      const end = escapeEnd(chars, i, (start) => {
        if (start === "[200~") {
          draft().paste = true;
        } else if (start === "[201~" && d) {
          d.paste = false;
        }
      });
      if (end < 0) {
        const text = chars.slice(i).join("");
        if (text.length <= TAIL_MAX) tails.set(sessionId, { text, at: now });
        return;
      }
      i = end;
      continue;
    }
    if (d?.paste) {
      if (ch !== "\r" && ch !== "\n") d.chars++;
      d.last = ch;
      d.lastKeyAt = now;
      continue;
    }
    const code = ch.codePointAt(0)!;
    if (ch === "\r" || ch === "\n") {
      if (d && d.chars > 0 && d.last === "\\") {
        d.last = "";
        continue;
      }
      drafts.delete(sessionId);
      d = undefined;
    } else if (code === 0x03 || code === 0x15) {
      drafts.delete(sessionId);
      d = undefined;
    } else if (code === 0x7f || code === 0x08) {
      if (d) {
        d.chars--;
        d.last = "";
        if (d.chars <= 0) {
          drafts.delete(sessionId);
          d = undefined;
        }
      }
    } else if (code >= 0x20) {
      const x = draft();
      x.chars++;
      x.last = ch;
      x.lastKeyAt = now;
    }
  }
}

function escapeEnd(
  chars: string[],
  i: number,
  seen: (start: string) => void,
): number {
  const next = chars[i + 1];
  if (next === undefined) return -1;
  if (next === "[") {
    if (chars[i + 2] === "M") return i + 5 < chars.length ? i + 5 : -1;
    let j = i + 2;
    while (j < chars.length && /[0-?]/.test(chars[j])) j++;
    while (j < chars.length && /[ -/]/.test(chars[j])) j++;
    if (j >= chars.length) return -1;
    seen(chars.slice(i + 1, j + 1).join(""));
    return j;
  }
  if (next === "]" || next === "P" || next === "_" || next === "^") {
    for (let j = i + 2; j < chars.length; j++) {
      if (chars[j] === "\x07") return j;
      if (chars[j] === ESC && chars[j + 1] === "\\") return j + 1;
    }
    return -1;
  }
  if (next === "O") return i + 2 < chars.length ? i + 2 : -1;
  return i + 1;
}
