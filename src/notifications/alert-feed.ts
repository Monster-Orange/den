import { randomUUID } from "node:crypto";
import {
  ALERT_KINDS,
  agentLink,
  alertBody,
  type AlertPrefs,
  type AlertWhy,
  inQuietHours,
} from "../ui/server/alerts.js";
import type { UiLanguage } from "../shared/ui-language.js";

export interface Alert {
  seq: number;
  id: string;
  at: string;
  why: AlertWhy;
  agent: string;
  title: string;
  body: string;
  project: string;
  link: string;
}

export interface AlertFeedDeps {
  prefs: () => AlertPrefs;
  lang: () => UiLanguage;
  zone?: () => string | null;
  title: () => string;
  nameOf: (agent: string) => string;
  now?: () => number;
  muted?: (agent: string, workspace: string) => boolean;
  push?: (a: Alert, prefs: AlertPrefs) => Promise<unknown>;
}

export const ALERT_FEED_MAX = 50;

export class AlertFeed {
  private readonly items: Alert[] = [];
  private seq = 0;
  private readonly now: () => number;

  constructor(private readonly d: AlertFeedDeps) {
    this.now = d.now ?? Date.now;
  }

  needs(n: { agent: string; workspace: string; why: AlertWhy }): Alert | null {
    let prefs: AlertPrefs;
    try {
      prefs = this.d.prefs();
    } catch {
      return null;
    }
    const at = new Date(this.now());
    let zone: string | null = null;
    try {
      zone = this.d.zone?.() ?? null;
    } catch {
      zone = null;
    }
    if (inQuietHours(prefs, at, zone)) return null;
    if (ALERT_KINDS[n.why]?.alert === "opt-in" && !prefs.finished) return null;
    try {
      if (this.d.muted?.(n.agent, n.workspace)) return null;
    } catch {
      /* empty */
    }
    let lang: UiLanguage = "en";
    let name = n.agent;
    let title = "";
    try {
      lang = this.d.lang();
      name = this.d.nameOf(n.agent) || n.agent;
      title = this.d.title();
    } catch {
      /* empty */
    }
    const a: Alert = {
      seq: ++this.seq,
      id: randomUUID(),
      at: at.toISOString(),
      why: n.why,
      agent: n.agent,
      title,
      body: alertBody(lang, n.why, name),
      link: agentLink(n.workspace, n.agent),
      project: n.workspace,
    };
    this.items.push(a);
    if (this.items.length > ALERT_FEED_MAX)
      this.items.splice(0, this.items.length - ALERT_FEED_MAX);
    if (prefs.phone && this.d.push)
      void this.d.push(a, prefs).catch(() => undefined);
    return a;
  }

  latest(): number {
    return this.seq;
  }

  after(after: number | null): {
    seq: number;
    alerts: Alert[];
    prefs: { desktop: boolean; sound: boolean; tab_count: boolean };
  } {
    let p = { desktop: true, sound: false, tab_count: true };
    try {
      const x = this.d.prefs();
      p = { desktop: x.desktop, sound: x.sound, tab_count: x.tabCount };
    } catch {
      /* empty */
    }
    if (after === null || after > this.seq || (!p.desktop && !p.sound))
      return { seq: this.seq, alerts: [], prefs: p };
    return {
      seq: this.seq,
      alerts: this.items.filter((a) => a.seq > after),
      prefs: p,
    };
  }
}
