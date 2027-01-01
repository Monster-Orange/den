import * as fs from "fs";
import * as path from "path";
import { randomUUID } from "crypto";
import type { HostClient } from "../sessions/client.js";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { recordHoldsText } from "../outbox/record-reader.js";
import { transcriptFile } from "../shared/agents/den-claude.js";
import {
  boxShowsPasteOf,
  inputLineBlank,
  inputLineWords,
  screenText,
  typedCheck,
  typingCheck,
  type TypingCheck,
  type TypingScreen,
} from "../shared/agents/trust-prompt.js";

export const UNSENT_MS = 10 * 60_000;
export const SEEN_MS = 3000;
export const MAX_PRESSES = 4;
const LANDED_MS = 2000;
const LOOK_MS = 100;
const LOOK_STEPS = [70, 130, 90, 170, 110, 60, 150];
const FRAME_MS = 5000;
const READY_POLL_MS = 150;

const PROMPT_MARK = /(?:^|\n)[ \t]*(?:│[ \t]*)?[>❯](?![\t\p{Zs}]*\d+[.)])/gu;
const BOX_END = /\n[ \t]*[─━╰]/u;
const ERASE_LINE = "\x15";
const ERASE_MAX = 60;
const ERASE_MISSES = 2;
const ERASE_WAIT_MS = 1000;
const OURS_MIN = 8;
const PASTED_ONLY = /^[\s│|]*\[Pasted text [^\]\n]*\][\s│|]*$/u;
const NEW_BELOW = 20;
const TRY_SUGGESTION = /^[\s│|]*Try\s*"[^\n]*"[\s│|]*$/u;

const alnum = (s: string): string => s.replace(/[^\p{L}\p{N}]/gu, "");

function boxText(output: string): string | null {
  const screen = screenText(output);
  const mark = [...screen.matchAll(PROMPT_MARK)].pop();
  if (!mark) return null;
  return screen.slice(mark.index + mark[0].length).split(BOX_END)[0]!;
}

export function onlyOurs(output: string, text: string): boolean {
  const box = alnum(boxText(output) ?? "");
  return box.length >= OURS_MIN && alnum(text).startsWith(box);
}

export function othersPaste(output: string, left: Unsent): boolean {
  return (
    !left.seen &&
    PASTED_ONLY.test(boxText(output) ?? "") &&
    !pastedOnly(output, left)
  );
}

function pastedOnly(output: string, left: Unsent): boolean {
  if (!PASTED_ONLY.test(boxText(output) ?? "")) return false;
  if (!left.seen) return !!left.quiet;
  return boxAsPressed(output) === left.pressedBox;
}

export function holdsOurs(output: string, left: Unsent): boolean {
  return onlyOurs(output, left.text) || pastedOnly(output, left);
}

function restIsOurs(output: string, left: Unsent): boolean {
  const box = boxText(output);
  if (box === null) return false;
  return alnum(left.text).startsWith(alnum(box)) || pastedOnly(output, left);
}

export function boxHolds(output: string, text: string): boolean {
  const box = boxText(output);
  if (box === null) return false;
  if (/\[Pasted [^\]\n]*\]/.test(box)) return true;
  const typed = alnum(box);
  return !!typed && alnum(text).includes(typed.slice(0, 40));
}

export async function screenOf(
  c: HostClient,
  sessionId: string,
): Promise<string> {
  return (await c.scrollback(sessionId, 256 * 1024)).toString("utf-8");
}

export async function lookUntil(
  c: HostClient,
  sessionId: string,
  ms: number,
  done: (screen: string) => boolean,
): Promise<string> {
  const deadline = Date.now() + ms;
  for (;;) {
    const now = await screenOf(c, sessionId);
    if (done(now) || Date.now() >= deadline) return now;
    await new Promise((r) => setTimeout(r, LOOK_MS));
  }
}

async function eraseTyped(
  c: HostClient,
  sessionId: string,
  rt: TypingScreen | undefined,
  left: Unsent,
  held?: () => boolean,
): Promise<string> {
  let now = await screenOf(c, sessionId);
  let misses = 0;
  for (let i = 0; i < ERASE_MAX && misses < ERASE_MISSES; i++) {
    if (inputLineBlank(now, rt) || typingCheck(now, rt) === "dialog") break;
    if (held?.() || !restIsOurs(now, left)) break;
    const before = boxText(now);
    c.write(sessionId, Buffer.from(ERASE_LINE, "utf-8"));
    now = await lookUntil(
      c,
      sessionId,
      ERASE_WAIT_MS,
      (x) => boxText(x) !== before,
    );
    misses = boxText(now) === before ? misses + 1 : 0;
  }
  return now;
}

export function underPrompt(output: string): number {
  const screen = screenText(output);
  const mark = [...screen.matchAll(PROMPT_MARK)].pop();
  return mark ? alnum(screen.slice(mark.index + mark[0].length)).length : 0;
}

export function boxAsPressed(output: string): string {
  return alnum(boxText(output) ?? "");
}

export function boxChanged(
  screen: string,
  rt: TypingScreen | undefined,
  left: Unsent,
): boolean {
  if (boxIsExactly(screen, left.text)) return false;
  const whole = wholeBox(screen);
  const under = !!whole && !!squeezed(whole) && whole !== boxText(screen);
  if (!inputLineWords(screen, rt, true) && !under) return false;
  return !samePaste(screen, left);
}

export const boxShown = (screen: string): string =>
  squeezed(boxText(screen) ?? "");

function samePaste(screen: string, left: Unsent): boolean {
  return (
    !!left.seen &&
    PASTED_ONLY.test(boxText(screen) ?? "") &&
    boxShown(screen) === left.pressedShown
  );
}

const squeezed = (s: string): string => s.replace(/\s+/gu, "");

const BOX_TOP = /(?:^|\n)[ \t]*[─━╭][^\n]*\n[ \t]*(?:│[ \t]*)?[>❯]/gu;

function wholeBox(output: string, skipHint = false): string | null {
  const screen = screenText(output, { skipHint });
  const top = [...screen.matchAll(BOX_TOP)].pop();
  if (!top) return boxText(output);
  return screen.slice(top.index + top[0].length).split(BOX_END)[0]!;
}

export function boxIsExactly(screen: string, text: string): boolean {
  const box = wholeBox(screen);
  return box !== null && squeezed(box) === squeezed(text);
}

export const resumes = (left: Unsent | undefined, text: string): boolean =>
  !!left &&
  left.text === text &&
  (!!left.presses || Date.now() - left.at < UNSENT_MS);

export const pressedThenChanged = (
  screen: string,
  rt: TypingScreen | undefined,
  left: Unsent | undefined,
  text: string,
): boolean =>
  left?.text === text && !!left.presses && boxChanged(screen, rt, left);

export function underAsPressed(output: string): string {
  const screen = screenText(output);
  const mark = [...screen.matchAll(PROMPT_MARK)].pop();
  return mark
    ? screen.slice(mark.index + mark[0].length).replace(/[^\p{L}]/gu, "")
    : "";
}

export function sameBox(output: string, text: string, under: number): boolean {
  return boxHolds(output, text) && underPrompt(output) <= under + NEW_BELOW;
}

export function frameComplete(
  output: string,
  rt: TypingScreen | undefined,
): boolean {
  const ip = rt?.inputPrompt;
  if (!ip) return true;
  const screen = screenText(output);
  const re = new RegExp(ip.match.source, ip.match.flags.replace("g", "") + "g");
  let m: RegExpExecArray | null = null;
  for (let x = re.exec(screen); x; x = re.exec(screen)) {
    m = x;
    if (x[0] === "") re.lastIndex++;
  }
  if (!m) return true;
  if (!/(?:^|\n)[ \t]*[─━╭][^\n]*$/u.test(screen.slice(0, m.index)))
    return true;
  return BOX_END.test(screen.slice(m.index + m[0].length));
}

async function anyLook(
  c: HostClient,
  sessionId: string,
  hit: (screen: string) => boolean,
): Promise<string | null> {
  for (const ms of LOOK_STEPS) {
    await new Promise((r) => setTimeout(r, ms));
    const screen = await screenOf(c, sessionId);
    if (hit(screen)) return screen;
  }
  return null;
}

export async function pressEnter(
  c: HostClient,
  sessionId: string,
  enter: string,
  gone: (screen: string) => boolean,
  rt?: TypingScreen,
): Promise<boolean> {
  c.write(sessionId, Buffer.from(enter, "utf-8"));
  await new Promise((r) => setTimeout(r, LOOK_MS));
  if (!gone(await lookUntil(c, sessionId, LANDED_MS, gone))) return false;
  if (await anyLook(c, sessionId, (x) => !gone(x))) return false;
  const drawn = (x: string) =>
    frameComplete(x, rt) || typingCheck(x, rt) === "dialog";
  const again = await lookUntil(c, sessionId, FRAME_MS, drawn);
  return drawn(again) && gone(again);
}

export function echoes(output: string, text: string): number {
  const screen = screenText(output);
  const mark = [...screen.matchAll(PROMPT_MARK)].pop();
  const needle = alnum(text);
  if (!mark || needle.length < OURS_MIN) return 0;
  return alnum(screen.slice(0, mark.index)).split(needle).length - 1;
}

export function tookItLate(
  screen: string,
  rt: TypingScreen | undefined,
  left: Unsent | undefined,
  text: string,
): boolean {
  return (
    left?.text === text &&
    left.pressed !== undefined &&
    inputLineBlank(screen, rt) &&
    echoes(screen, text) > (left.echoed ?? 0)
  );
}

export async function settledScreen(
  c: HostClient,
  sessionId: string,
  o: { quiet: number; max: number },
  look: (screen: string) => TypingCheck,
): Promise<{ said: string; check: TypingCheck } | null> {
  const deadline = Date.now() + o.max;
  let last = "";
  let changedAt = Date.now();
  let said = "";
  for (;;) {
    const s = (await c.list()).find((x) => x.ref.id === sessionId);
    if (!s || s.exited) return null;
    said = await screenOf(c, sessionId);
    if (said !== last) {
      last = said;
      changedAt = Date.now();
    } else if (said && Date.now() - changedAt >= o.quiet) {
      const check = look(said);
      if (check !== "not_at_prompt") return { said, check };
    }
    if (Date.now() >= deadline) return { said, check: look(said) };
    await new Promise((r) => setTimeout(r, READY_POLL_MS));
  }
}

export interface Unsent {
  text: string;
  at: number;
  footer: number;
  covered?: boolean;
  seen?: boolean;
  pressed?: number;
  pressedBox?: string;
  pressedUnder?: string;
  echoed?: number;
  retyped?: number;
  presses?: number;
  pressedShown?: string;
  deliveryId?: string;
  writeId?: string;
  sent?: boolean;
  quiet?: boolean;
  theirs?: boolean;
  joined?: boolean;
}

const PART = 24;

function holdsPartOf(screen: string, text: string): boolean {
  const box = alnum(wholeBox(screen) ?? "");
  const den = alnum(text);
  return box.includes(den.slice(0, PART)) || box.includes(den.slice(-PART));
}

function showsForeign(
  screen: string,
  rt: TypingScreen | undefined,
  left: Unsent,
): boolean {
  const box = boxText(screen) ?? "";
  if (left.seen || left.quiet || inputLineBlank(screen, rt)) return false;
  if (!/\[Pasted /.test(box))
    return !holdsOurs(screen, left) && !holdsPartOf(screen, left.text);
  return (
    PASTED_ONLY.test(box) && !boxShowsPasteOf(screenText(screen), left.text)
  );
}

export const provenBy = (
  left: Unsent,
  lastWrite: string | undefined,
): Unsent => ({
  ...left,
  quiet: !!left.writeId && left.writeId === lastWrite,
});

const infoOf = async (c: HostClient, sessionId: string) =>
  (await c.list()).find((x) => x.ref.id === sessionId);

const checked = async (
  c: HostClient,
  sessionId: string,
  left: Unsent,
): Promise<Unsent> =>
  left.writeId ? provenBy(left, (await infoOf(c, sessionId))?.writeId) : left;

export async function recallOwn(
  c: HostClient,
  stateDir: string,
  sessionId: string,
): Promise<Unsent | undefined> {
  const left = recallTyped(stateDir, sessionId);
  if (!left) return undefined;
  const info = await infoOf(c, sessionId);
  const proven = provenBy(left, info?.writeId);
  const typedSince = Date.parse(info?.inputAt ?? "") >= left.at;
  if (left.writeId && !left.sent && !proven.quiet && !typedSince) {
    keepTyped(stateDir, sessionId, undefined);
    return undefined;
  }
  return proven;
}

export function boxIsOurs(
  stateDir: string,
  sessionId: string,
  screen: string,
  rt: TypingScreen | undefined,
  lastWrite: string | undefined,
): boolean {
  const left = recallTyped(stateDir, sessionId);
  if (!left) return false;
  const proven = provenBy(left, lastWrite);
  if (othersPaste(screen, proven) || boxHasMore(screen, proven, rt))
    return false;
  return holdsOurs(screen, proven) || ownTextShown(left, screen, rt);
}

function boxHasMore(
  screen: string,
  left: Unsent,
  rt: TypingScreen | undefined,
): boolean {
  if (!rt?.inputPrompt) return false;
  const framed = [...screenText(screen).matchAll(BOX_TOP)].length > 0;
  const box = framed ? wholeBox(screen, true) : null;
  if (box === null || TRY_SUGGESTION.test(box)) return false;
  if (/\[Pasted /.test(box)) return !PASTED_ONLY.test(box);
  const bare = (s: string) => squeezed(s.replace(/[│|]/gu, ""));
  return !bare(left.text).includes(bare(box));
}

const SENT_SETTLE_MS = 15_000;

export async function personSentIt(
  c: HostClient,
  stateDir: string,
  sessionId: string,
  text: string,
  rec: Transcribed,
): Promise<boolean | "hold"> {
  if (sentByPerson(stateDir, sessionId, text, rec)) return true;
  const left = recallTyped(stateDir, sessionId);
  if (left?.text !== text || !left.joined) return false;
  const at = Date.parse((await infoOf(c, sessionId))?.lineAt ?? "");
  if (!(at > left.at)) return false;
  return !transcriptOf(rec) || Date.now() - at < SENT_SETTLE_MS
    ? "hold"
    : false;
}

export async function holdsOthersPaste(
  c: HostClient,
  stateDir: string,
  sessionId: string,
  screen: string,
  resume: boolean,
  rt: TypingScreen | undefined,
): Promise<boolean> {
  const left = await recallOwn(c, stateDir, sessionId);
  if (!left) return false;
  const known = (await infoOf(c, sessionId))?.writeId !== undefined;
  if ((resume || known) && othersPaste(screen, left)) return true;
  if (!boxHasMore(screen, left, rt)) return false;
  if (behindDens(screen, left))
    keepTyped(stateDir, sessionId, { ...left, quiet: false, joined: true });
  return true;
}

function behindDens(screen: string, left: Unsent): boolean {
  const box = wholeBox(screen) ?? "";
  const more = /\[Pasted text #\d+(?: \+(\d+) lines)?\]/.exec(box);
  if (!more) return holdsPartOf(screen, left.text);
  return Number(more[1] ?? 0) === left.text.trimEnd().split("\n").length - 1;
}

type Transcribed = { resumeToken?: string; claudeConfigDir?: string };

const transcriptOf = (rec: Transcribed) =>
  transcriptFile(rec.resumeToken, {
    ...process.env,
    ...(rec.claudeConfigDir ? { CLAUDE_CONFIG_DIR: rec.claudeConfigDir } : {}),
  });

export function sentByPerson(
  stateDir: string,
  sessionId: string,
  text: string,
  rec: Transcribed,
): boolean {
  const left = recallTyped(stateDir, sessionId);
  if (left?.text !== text || !left.joined) return false;
  const file = transcriptOf(rec);
  if (!file || !recordHoldsText(file, text, left.at)) return false;
  keepTyped(stateDir, sessionId, undefined);
  return true;
}

export async function writeTyped(
  c: HostClient,
  stateDir: string,
  sessionId: string,
  body: string,
  left: Unsent,
): Promise<void> {
  const writeId = randomUUID();
  keepTyped(stateDir, sessionId, { ...left, writeId });
  c.write(sessionId, Buffer.from(body, "utf-8"), { writeId });
  keepTyped(stateDir, sessionId, { ...left, writeId, sent: true });
}

function mayStillBeThere(
  left: Unsent,
  said: string,
  rt: TypingScreen | undefined,
): boolean {
  if (left.theirs || left.joined || Date.now() - left.at >= UNSENT_MS)
    return false;
  if (!left.covered && !left.seen) return true;
  return !!rt?.inputPrompt && !inputLineBlank(said, rt);
}

export const unsent = new Map<string, Unsent>();

const pressedThrough = new Map<string, Map<string, number>>();

function notePressedThrough(sessionId: string, deliveryId: string): void {
  const of = pressedThrough.get(sessionId) ?? new Map<string, number>();
  const now = Date.now();
  for (const [t, at] of of) if (now - at >= UNSENT_MS) of.delete(t);
  of.set(deliveryId, now);
  pressedThrough.set(sessionId, of);
}

export function takePressedThrough(
  sessionId: string,
  deliveryId: string,
): boolean {
  const of = pressedThrough.get(sessionId);
  const at = of?.get(deliveryId);
  if (at === undefined) return false;
  of!.delete(deliveryId);
  return Date.now() - at < UNSENT_MS;
}

const typedFile = (stateDir: string): string =>
  path.join(stateDir, "typed-unsent.json");

function typedOnDisk(stateDir: string): Record<string, Unsent> {
  try {
    return JSON.parse(fs.readFileSync(typedFile(stateDir), "utf-8"));
  } catch {
    return {};
  }
}

export function recallTyped(
  stateDir: string,
  sessionId: string,
): Unsent | undefined {
  const left = unsent.get(sessionId) ?? typedOnDisk(stateDir)[sessionId];
  if (left) unsent.set(sessionId, left);
  return left;
}

export function keepTyped(
  stateDir: string,
  sessionId: string,
  left: Unsent | undefined,
): void {
  const all = typedOnDisk(stateDir);
  if (left) {
    unsent.set(sessionId, left);
    all[sessionId] = left;
  } else {
    unsent.delete(sessionId);
    delete all[sessionId];
  }
  writeFileAtomic(typedFile(stateDir), JSON.stringify(all), { mode: 0o600 });
}

export function dropDeadTyped(
  stateDir: string,
  live: ReadonlySet<string>,
): number {
  const all = typedOnDisk(stateDir);
  const dead = Object.keys(all).filter((id) => !live.has(id));
  for (const id of [...unsent.keys()]) if (!live.has(id)) unsent.delete(id);
  if (!dead.length) return 0;
  for (const id of dead) delete all[id];
  writeFileAtomic(typedFile(stateDir), JSON.stringify(all), { mode: 0o600 });
  return dead.length;
}

export function ownTextShown(
  left: Unsent,
  screen: string,
  rt: TypingScreen | undefined,
): boolean {
  return (
    Date.now() - left.at < UNSENT_MS &&
    !inputLineBlank(screen, rt) &&
    typedCheck(screen, rt, left.text, left.footer) === "ok"
  );
}

export async function settleOwnText(
  c: HostClient,
  sessionId: string,
  rt: TypingScreen | undefined,
  o: {
    left: Unsent;
    said: string;
    check: TypingCheck;
    forget: () => void;
    keep?: (left: Unsent) => void;
    held?: () => boolean;
    mayRetype?: () => Promise<boolean>;
  },
): Promise<{ said: string; check: TypingCheck; retyped?: number } | null> {
  const { said, check } = o;
  const left = await checked(c, sessionId, o.left);
  const found = { said, check };
  const nothingNewUnder =
    left.pressed === undefined || underPrompt(said) <= left.pressed + NEW_BELOW;
  const notAnEcho =
    !left.seen ||
    boxAsPressed(said) !== left.pressedBox ||
    underAsPressed(said) === left.pressedUnder;
  if (
    holdsOurs(said, left) &&
    notAnEcho &&
    !left.covered &&
    !(left.presses && !boxIsExactly(said, left.text)) &&
    nothingNewUnder &&
    !o.held?.()
  ) {
    const empty = await eraseTyped(c, sessionId, rt, left, o.held);
    if (!inputLineBlank(empty, rt)) return null;
    o.forget();
    return { said: empty, check: typingCheck(empty, rt) };
  }
  if (showsForeign(said, rt, left)) o.keep?.({ ...o.left, theirs: true });
  else if (boxHasMore(said, left, rt) && behindDens(said, left))
    o.keep?.({ ...o.left, joined: true });
  if (check !== "ok") return found;
  if (ownTextShown(left, said, rt) || mayStillBeThere(left, said, rt))
    return { ...found, check: "not_at_prompt" };
  let now = found;
  if (left.seen) {
    const back = await anyLook(c, sessionId, (x) => ownTextShown(left, x, rt));
    if (back) return { said: back, check: "not_at_prompt" };
    const again = await lookUntil(c, sessionId, FRAME_MS, (x) =>
      frameComplete(x, rt),
    );
    if (!frameComplete(again, rt) || ownTextShown(left, again, rt))
      return { said: again, check: "not_at_prompt" };
    now = { said: again, check: typingCheck(again, rt) };
  }
  const aged = Date.now() - left.at >= UNSENT_MS;
  if (aged && o.mayRetype && !(await o.mayRetype()))
    return { ...now, check: "not_at_prompt" };
  if (left.pressed !== undefined && left.deliveryId)
    notePressedThrough(sessionId, left.deliveryId);
  o.forget();
  return aged ? { ...now, retyped: (left.retyped ?? 0) + 1 } : now;
}

export async function takeBackTyped(
  c: HostClient,
  sessionId: string,
  rt: TypingScreen | undefined,
  o: { left: Unsent; forget: () => void; held?: () => boolean },
): Promise<void> {
  if (o.left.covered) return;
  const left = await checked(c, sessionId, o.left);
  const now = await lookUntil(c, sessionId, SEEN_MS, (x) => holdsOurs(x, left));
  const enterCouldBePressedAgain =
    left.seen && underAsPressed(now) !== left.pressedUnder;
  if (!holdsOurs(now, left) || enterCouldBePressedAgain) return;
  if (left.presses && !boxIsExactly(now, left.text)) return;
  const after = await eraseTyped(c, sessionId, rt, left, o.held);
  if (tookItLate(after, rt, left, left.text)) return;
  if (inputLineBlank(after, rt)) o.forget();
}
