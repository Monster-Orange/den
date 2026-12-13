import {
  promptOnScreen,
  trustAnswerKey,
  type TrustPrompt,
} from "./trust-prompt.js";

const ACCOUNT_NOTICE =
  /This\s+session\s+belongs\s+to\s+another\s+account(?:,\s+so\s+nothing\s+was\s+sent)?\.\s+Send\s+a\s+message\s+to\s+(?:choose\s+which\s+account\s+to\s+use|see\s+your\s+options)\./;

export type AccountChooser = Required<TrustPrompt> & { afterMax?: number };

export interface HeldAgent {
  agent: string;
  from: string;
  to: string;
}

export interface AccountPairs {
  allowed: readonly string[];
  declined: readonly string[];
}

export interface AccountAsk {
  pair: string;
  from: string;
  to: string;
  agents: string[];
}

export function accountDialogOnScreen(output: string): boolean {
  return promptOnScreen(output, { match: ACCOUNT_NOTICE });
}

export function accountKey(
  output: string,
  chooser: AccountChooser | null,
): "enter" | "down" | null {
  if (!chooser) return null;
  const yes = new RegExp(`^[^\\n]*?(?:${chooser.yes.source})`);
  return trustAnswerKey(output, { ...chooser, yes });
}

export function pairKey(from: string, to: string): string {
  return `${from}>${to}`;
}

export function accountAsk(
  from: string,
  to: string,
  agents: string[],
): AccountAsk {
  return { pair: pairKey(from, to), from, to, agents };
}

export function accountPlan(
  held: readonly HeldAgent[],
  pairs: AccountPairs,
  canAnswer: boolean,
): { answer: string[]; ask: AccountAsk[]; byHand: AccountAsk[] } {
  const answer: string[] = [];
  const ask = new Map<string, AccountAsk>();
  const byHand = new Map<string, AccountAsk>();
  const join = (m: Map<string, AccountAsk>, h: HeldAgent) => {
    const one = m.get(pairKey(h.from, h.to)) ?? accountAsk(h.from, h.to, []);
    one.agents.push(h.agent);
    m.set(one.pair, one);
  };
  for (const h of held) {
    const pair = pairKey(h.from, h.to);
    if (!canAnswer || !h.from || !h.to) join(byHand, h);
    else if (pairs.allowed.includes(pair)) answer.push(h.agent);
    else if (!pairs.declined.includes(pair)) join(ask, h);
  }
  return { answer, ask: [...ask.values()], byHand: [...byHand.values()] };
}
