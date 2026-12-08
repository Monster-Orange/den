export declare const DELAYS: number[];
export declare const TIMEOUT_MS: number;
export declare const IDEMPOTENT_RETRIES: number;

export interface ActionError {
  status?: number;
  /** The answer that wasn't ok. */
  response?: Response;
  body?: unknown;
  network?: boolean;
  timeout?: boolean;
  message?: string;
}
export interface ActionSpec<T = unknown> {
  /** Its identity: a second press while it runs returns the same promise. */
  key: string;
  button?: HTMLElement | null;
  /** A throw, or a Response that isn't ok, is a failure. */
  run: (ctx: {
    id: string;
    attempt: number;
    signal: AbortSignal;
  }) => T | Promise<T>;
  /** Safe to repeat: automatic retries with backoff. */
  idempotent?: boolean;
  /** Automatic retries; default 2 when idempotent, else 0. */
  retries?: number;
  /** Actions of one lane run one after another. */
  lane?: string;
  timeoutMs?: number;
  /** A brief toast; without it success is quiet. */
  success?: string | ((result: T) => string);
  /** The failure notice's title. */
  failure?: string | ((error: ActionError) => string | Promise<string>);
  /** A refusal: this link in place of Try again. */
  next?: (error: ActionError) => { label: string; href: string } | null;
  undo?: (what: { result?: T; error?: ActionError }) => unknown;
  onDone?: (result: T) => void;
  onFail?: (error: ActionError) => void;
}
export type ActionOutcome<T = unknown> =
  | { ok: true; result: T }
  | { ok: false; error: ActionError };

export declare function configureAction(c?: {
  /** The waits between automatic retries. */
  delays?: number[];
  /** Keep the request id after the server answered with an error. */
  keepId?: boolean;
}): void;
/** Never rejects. */
export declare function runAction<T = unknown>(
  spec: ActionSpec<T>,
): Promise<ActionOutcome<T>>;
export declare function actionState(key: string): "pending" | "failed" | null;
