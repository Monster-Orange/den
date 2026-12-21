import { accountDialogOnScreen } from "../shared/agents/account-dialog.js";
import { agentPagePath } from "../shared/agent-links.js";
import type { AgentRecord } from "../shared/agents/records.js";
import { getRuntime } from "../shared/agents/runtimes.js";
import {
  dialogLine,
  dialogWords,
  promptOnScreen,
  type TypingScreen,
} from "../shared/agents/trust-prompt.js";
import { sampleOf, SAMPLES_MAX } from "./screen-sample.js";
import type { NoteMsg, NotificationStore } from "./notifications.js";

export const STUCK_SUBJECT = "record:stuck-dialogs";
const SCROLLBACK = 64 * 1024;

export interface ScreenSeen {
  agent: string;
  workspace: string;
  name: string;
  screen: string;
  rt: TypingScreen | undefined;
  turnAt?: number;
  named?: boolean;
}

export interface StuckDeps {
  store: Pick<NotificationStore, "list" | "add" | "remove" | "markRead">;
  now: () => number;
  minutes: () => number;
  screens: () => Promise<ScreenSeen[] | null>;
  tellLead?: (
    agent: string,
    workspace: string,
    name: string,
    words: string,
  ) => Promise<boolean>;
}

interface Stuck {
  seen: ScreenSeen;
  line: string;
  words: string;
  since: number;
}

export class StuckDialogs {
  private since = new Map<string, { line: string; since: number }>();
  private readonly told = new Set<string>();
  private readonly leadTold = new Set<string>();
  private started = false;

  constructor(private readonly d: StuckDeps) {}

  private row() {
    return this.d.store.list().find((n) => n.subject === STUCK_SUBJECT);
  }

  async check(): Promise<void> {
    const seen = await this.d.screens();
    if (seen === null) return;
    const now = this.d.now();
    const wait = this.d.minutes() * 60_000;
    const kept = this.started
      ? new Set<string>()
      : new Set(
          this.row()?.links?.map((l) => l.href) ??
            [this.row()?.link].filter((l): l is string => !!l),
        );
    const before = !this.started;
    this.started = true;
    const next = new Map<string, { line: string; since: number }>();
    const stuck: Stuck[] = [];
    for (const s of seen) {
      const line = s.named ? null : dialogLine(s.screen, s.rt);
      if (!line) continue;
      const prev = this.since.get(s.agent);
      let since = now;
      if (prev?.line === line && !((s.turnAt ?? 0) > prev.since))
        since = prev.since;
      else if (kept.has(agentPagePath(s.workspace, s.agent))) {
        since = now - wait;
        if (before) this.leadTold.add(`${s.agent}\n${line}`);
      }
      next.set(s.agent, { line, since });
      const words = dialogWords(s.screen, s.rt) ?? line;
      if (now - since >= wait) stuck.push({ seen: s, line, words, since });
    }
    this.since = next;
    this.say(
      stuck.sort(
        (a, b) => a.since - b.since || a.seen.agent.localeCompare(b.seen.agent),
      ),
    );
    await this.tellLeads(stuck);
  }

  private async tellLeads(stuck: readonly Stuck[]): Promise<void> {
    const ids = new Set(stuck.map((s) => `${s.seen.agent}\n${s.line}`));
    for (const id of this.leadTold) if (!ids.has(id)) this.leadTold.delete(id);
    for (const s of stuck) {
      const id = `${s.seen.agent}\n${s.line}`;
      if (this.leadTold.has(id)) continue;
      const sent = await this.d.tellLead?.(
        s.seen.agent,
        s.seen.workspace,
        s.seen.name,
        s.words,
      );
      if (sent) this.leadTold.add(id);
    }
  }

  private say(stuck: readonly Stuck[]): void {
    const ids = stuck.map((s) => `${s.seen.agent}\n${s.line}`);
    for (const id of this.told) if (!ids.includes(id)) this.told.delete(id);
    const row = this.row();
    const ours = (n: { subject: string }) => n.subject === STUCK_SUBJECT;
    if (!stuck.length) {
      if (row) this.d.store.remove(ours);
      return;
    }
    const links = stuck.map((s, i) => ({
      href: agentPagePath(s.seen.workspace, s.seen.agent),
      label: `${s.seen.name}: ${s.words}`,
      ...(i < SAMPLES_MAX ? { screen: sampleOf(s.seen.screen) } : {}),
    }));
    const [first] = stuck;
    const one = stuck.length === 1;
    const msg: NoteMsg = one
      ? {
          key: "bell.m.stuckDialog",
          vars: { name: first.seen.name, line: first.words },
        }
      : { key: "bell.m.stuckDialogs", vars: { n: stuck.length } };
    const had = new Set(row?.links?.map((l) => `${l.href}\n${l.label}`) ?? []);
    const known = links.every((l) => had.has(`${l.href}\n${l.label}`));
    if (row && known && had.size === links.length) return;
    if (!row && ids.every((id) => this.told.has(id))) return;
    for (const id of ids) this.told.add(id);
    if (row) this.d.store.remove(ours);
    const added = this.d.store.add({
      kind: "waiting",
      subject: STUCK_SUBJECT,
      scope: `workspace/${first.seen.workspace}`,
      text: one
        ? `${first.seen.name} needs you: ${first.words}`
        : `${stuck.length} agents need you: ${links.map((l) => l.label).join("; ")}`,
      msg,
      link: links[0].href,
      links,
    });
    if (added && row?.read && known) this.d.store.markRead({ id: added.id });
  }
}

export interface ScreenHost {
  list(): Promise<{ ref: { id: string }; exited?: unknown }[]>;
  scrollback(id: string, bytes: number): Promise<Buffer>;
}

export interface ScreenFacts {
  waiting: (agent: string) => string | undefined;
  turnAt: (agent: string) => number | undefined;
}

export async function screensOf(
  host: ScreenHost,
  records: readonly Pick<
    AgentRecord,
    | "id"
    | "workspace"
    | "runtime"
    | "session"
    | "stoppedAt"
    | "displayName"
    | "persona"
  >[],
  facts: ScreenFacts,
): Promise<ScreenSeen[]> {
  const live = new Set(
    (await host.list()).filter((s) => !s.exited).map((s) => s.ref.id),
  );
  const out: ScreenSeen[] = [];
  for (const r of records) {
    if (r.stoppedAt || !live.has(r.session.id)) continue;
    const screen = (await host.scrollback(r.session.id, SCROLLBACK)).toString(
      "utf-8",
    );
    const rt = getRuntime(r.runtime);
    const why = facts.waiting(r.id);
    out.push({
      agent: r.id,
      workspace: r.workspace,
      name: r.displayName || r.persona || r.id,
      screen,
      rt,
      turnAt: facts.turnAt(r.id),
      named:
        why === "ask-dialog" ||
        accountDialogOnScreen(screen) ||
        (why === "permission" && promptOnScreen(screen, rt?.permissionPrompt)),
    });
  }
  return out;
}
