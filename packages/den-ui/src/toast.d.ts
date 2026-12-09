export declare const TOAST_WORDS: Record<string, Record<string, string>>;
export declare const PLAIN_MS: number;
export declare const ACTION_MS: number;

export interface ToastAction {
  key: string;
  label?: string;
  run?: () => void;
  copy?: string;
}
export interface ToastSpec {
  id?: string;
  text: string;
  kind?: "ok" | "error" | "info";
  actions?: ToastAction[];
  ms?: number;
  anchor?: Element | null;
  lines?: { text: string; data?: Record<string, string> }[];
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
