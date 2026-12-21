export interface SortableDrop {
  item: HTMLElement;
  list: HTMLElement;
  from: HTMLElement;
  prev: HTMLElement | null;
  next: HTMLElement | null;
}

export interface SortableOptions {
  item: string;
  handle: string;
  list: string;
  canDrag?: (item: HTMLElement) => boolean;
  allow?: (item: HTMLElement, list: HTMLElement) => boolean;
  onStart?: (item: HTMLElement) => void;
  onEnd?: () => void;
  onDrop?: (drop: SortableDrop) => void;
  longPress?: number;
  strip?: string[];
  gapLabel?: (item: HTMLElement, list: HTMLElement) => string;
  scroller?: Element;
}

export declare function sortable(
  root: HTMLElement,
  options: SortableOptions,
): { readonly active: boolean; cancel(): void; destroy(): void };
