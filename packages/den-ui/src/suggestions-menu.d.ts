/** One row: `label` is the name, `sub` the short description, `end` where it comes from. */
export interface SuggestionItem {
  id: string;
  label: string;
  sub?: string;
  end?: string;
}

/** The words the host passes: the kit has none of its own. */
export interface SuggestionWords {
  loading: string;
  none: string;
  empty: string;
  error: string;
  more: string;
  count(n: number): string;
  added(name: string): string;
}

export interface SuggestionsOptions {
  /** The listbox's name (aria-label). */
  label: string;
  /** The rows, or a promise of them. Asked once per "/", and again after an error. */
  load(): SuggestionItem[] | Promise<SuggestionItem[]>;
  /** The text that replaces the "/" and what follows it up to the caret. */
  insert(item: SuggestionItem): string;
  words: SuggestionWords;
  onPick?(item: SuggestionItem): void;
}

export interface Suggestions {
  close(): void;
  /** Drop the rows, for when the agent or its skills change. */
  refresh(): void;
  /** Take the menu off the box and the page. */
  destroy(): void;
}

/** At most this many rows are drawn. */
export const LIMIT: 50;

/** Rows for what has been typed after the "/", best first. */
export function match(items: SuggestionItem[], q: string): SuggestionItem[];

/** Add the "/" menu to a text box. */
export function wireSuggestions(
  textarea: HTMLTextAreaElement,
  options: SuggestionsOptions,
): Suggestions;
