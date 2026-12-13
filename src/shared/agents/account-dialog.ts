import { promptOnScreen } from "./trust-prompt.js";

const ACCOUNT_NOTICE =
  /This\s+session\s+belongs\s+to\s+another\s+account(?:,\s+so\s+nothing\s+was\s+sent)?\.\s+Send\s+a\s+message\s+to\s+(?:choose\s+which\s+account\s+to\s+use|see\s+your\s+options)\./;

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
): { answer: string[]; ask: AccountAsk[] } {
  const answer: string[] = [];
  const ask = new Map<string, AccountAsk>();
  for (const { agent, from, to } of held) {
    if (!from || !to) continue;
    const pair = pairKey(from, to);
    if (pairs.allowed.includes(pair)) answer.push(agent);
    else if (!pairs.declined.includes(pair)) {
      const one = ask.get(pair) ?? accountAsk(from, to, []);
      one.agents.push(agent);
      ask.set(pair, one);
    }
  }
  return { answer, ask: [...ask.values()] };
}
