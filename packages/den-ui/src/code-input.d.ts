export declare const CROCKFORD: string;

export interface CodeInputModel {
  id?: string;
  name?: string;
  label: string;
  help?: string;
  length?: number;
  groups?: number[];
  alphabet?: string;
  required?: boolean;
}

export interface CodeInputWords {
  progress?: string;
  checking?: string;
}

export interface CodeInputOptions {
  onComplete?: (code: string) => void;
  words?: CodeInputWords;
}

export interface CodeInput {
  value(): string;
  focus(): void;
  clear(): void;
  setError(message: string): void;
  setBusy(on: boolean): void;
  disable(on: boolean): void;
  destroy(): void;
}
export declare function normalizeCode(
  v: string,
  alphabet?: string,
  length?: number,
): string;

export declare function codeInputHtml(model: CodeInputModel): string;
export declare function wireCodeInput(
  el: HTMLElement | null,
  opts?: CodeInputOptions,
): CodeInput | null;
