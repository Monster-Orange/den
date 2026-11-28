export declare const CROCKFORD: string;

export interface CodeInputModel {
  /** The field's id (default den-code). */
  id?: string;
  /** The form field name the joined code posts under. */
  name?: string;
  /** The host's own words: the field's label. */
  label: string;
  /** The host's own words under the boxes. */
  help?: string;
  /** How many characters (default 8). */
  length?: number;
  /** Boxes per group, a dash between groups (default two halves). */
  groups?: number[];
  /** The characters a code may have (default Crockford base32). */
  alphabet?: string;
}

export interface CodeInputWords {
  /** For screen readers: "{n} of {total} typed". */
  progress?: string;
  /** The busy line while the host checks the code. */
  checking?: string;
}

export interface CodeInputOptions {
  /** The last character landed: called once per full code. */
  onComplete?: (code: string) => void;
  words?: CodeInputWords;
}

export interface CodeInput {
  value(): string;
  focus(): void;
  clear(): void;
  /** Wrong or expired: the message, the boxes cleared, back to the first. */
  setError(message: string): void;
  /** Checking: read-only, with words.checking and dots. */
  setBusy(on: boolean): void;
  disable(on: boolean): void;
  destroy(): void;
}

/** A typed or pasted code as the server reads it, cut to `length`. */
export declare function normalizeCode(
  v: string,
  alphabet?: string,
  length?: number,
): string;

export declare function codeInputHtml(model: CodeInputModel): string;

/** The code input in the page: the .den-code root, or an element around it. */
export declare function wireCodeInput(
  el: HTMLElement | null,
  opts?: CodeInputOptions,
): CodeInput | null;
