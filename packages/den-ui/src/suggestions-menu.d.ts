export interface SuggestionItem {
  id: string;
  label: string;
  sub?: string;
  end?: string;
}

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
  label: string;
  load(): SuggestionItem[] | Promise<SuggestionItem[]>;
  insert(item: SuggestionItem): string;
  words: SuggestionWords;
  onPick?(item: SuggestionItem): void;
}

export interface Suggestions {
  close(): void;
  refresh(): void;
  destroy(): void;
}

export const LIMIT: 50;

export function match(items: SuggestionItem[], q: string): SuggestionItem[];

export function wireSuggestions(
  textarea: HTMLTextAreaElement,
  options: SuggestionsOptions,
): Suggestions;
