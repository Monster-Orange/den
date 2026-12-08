export declare const DELAYS: number[];
export declare const TIMEOUT_MS: number;
export declare const IDEMPOTENT_RETRIES: number;

export interface ActionError {
  status?: number;
  response?: Response;
  body?: unknown;
  network?: boolean;
  timeout?: boolean;
  message?: string;
}
export interface ActionSpec<T = unknown> {
  key: string;
  button?: HTMLElement | null;
  run: (ctx: {
    id: string;
    attempt: number;
    signal: AbortSignal;
  }) => T | Promise<T>;
  idempotent?: boolean;
  retries?: number;
  lane?: string;
  timeoutMs?: number;
  success?: string | ((result: T) => string);
  failure?: string | ((error: ActionError) => string | Promise<string>);
  next?: (error: ActionError) => { label: string; href: string } | null;
  undo?: (what: { result?: T; error?: ActionError }) => unknown;
  onDone?: (result: T) => void;
  onFail?: (error: ActionError) => void;
}
export type ActionOutcome<T = unknown> =
  | { ok: true; result: T }
  | { ok: false; error: ActionError };

export declare function configureAction(c?: {
  delays?: number[];
  keepId?: boolean;
}): void;
export declare function runAction<T = unknown>(
  spec: ActionSpec<T>,
): Promise<ActionOutcome<T>>;
export declare function actionState(key: string): "pending" | "failed" | null;
