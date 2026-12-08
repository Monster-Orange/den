export declare const TOAST_WORDS: Record<string, Record<string, string>>;
export declare const PLAIN_MS: number;
export declare const ACTION_MS: number;

export interface ToastAction {
  /** retry and undo have the kit's own words; any other key needs a label. */
  key: string;
  label?: string;
  run?: () => void;
}
export interface ToastSpec {
  /** A toast with the same id replaces this one. */
  id?: string;
  text: string;
  /** error is announced as an alert and stays until closed. */
  kind?: "ok" | "error" | "info";
  actions?: ToastAction[];
  /** How long it stays; 0 is until closed. */
  ms?: number;
  /** The control it came from: inside a modal pop-up, the toast shows there. */
  anchor?: Element | null;
}
export interface Toast {
  el: HTMLElement;
  close: () => void;
}

export declare function configureToast(h?: {
  lang?: () => string;
  words?: Record<string, Record<string, string>>;
  css?: string | null;
}): void;
export declare function toastWord(key: string): string;
export declare function toastStack(anchor?: Element | null): HTMLElement;
export declare function showToast(spec: ToastSpec): Toast;
export declare function dismissToast(id: string): void;
