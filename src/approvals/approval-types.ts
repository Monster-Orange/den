import type { CoachAsk } from "./coach-ask.js";

export type ApprovalState =
  | "pending"
  | "running"
  | "done"
  | "denied"
  | "expired"
  | "withdrawn"
  | "lost";

export interface DetailKeyRec {
  key: string;
  vars?: Readonly<Record<string, string>>;
}

export interface Approval {
  id: string;
  actor: string;
  agent?: string;
  claimedAs?: string;
  action: string;
  args: Readonly<Record<string, unknown>>;
  summary: string;
  params?: Readonly<Record<string, string>>;
  details?: readonly string[];
  detailKeys?: readonly (DetailKeyRec | null)[];
  note?: string;
  ownMode?: readonly { agent: string; mode: string }[];
  choices?: readonly string[];
  coach?: CoachAsk;
  chosen?: Readonly<Record<string, true>>;
  requestedAt: number;
  expiresAt: number;
  state: ApprovalState;
  decidedBy?: string;
  decidedAt?: number;
  finishedAt?: number;
  result?: unknown;
  endedBecause?: "actor_gone";
  ticketHash?: string;
  lostBecause?: string;
  interrupted?: true;
  unknown?: true;
  ended?: true;
  before?: readonly string[];
}
