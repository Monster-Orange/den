/** Issue 2546: drag rows to reorder them, within or across lists. */
export interface SortableDrop {
  item: HTMLElement;
  /** The list it landed in, and the one it came from. */
  list: HTMLElement;
  from: HTMLElement;
  /** Its neighbours in that list, or null at an end. */
  prev: HTMLElement | null;
  next: HTMLElement | null;
}

export interface SortableOptions {
  /** A row that can move (selector). */
  item: string;
  /** Its grip (selector): a mouse drags from here only; touch also by a long press. */
  handle: string;
  /** A list rows live in (selector). */
  list: string;
  canDrag?: (item: HTMLElement) => boolean;
  /** May this row land in this list? */
  allow?: (item: HTMLElement, list: HTMLElement) => boolean;
  /** The row lifted: hold your repaints until onEnd. */
  onStart?: (item: HTMLElement) => void;
  onEnd?: () => void;
  /** Dropped somewhere new, before onEnd. Never after Esc. */
  onDrop?: (drop: SortableDrop) => void;
  longPress?: number;
  scroller?: Element;
}

export declare function sortable(
  root: HTMLElement,
  options: SortableOptions,
): { readonly active: boolean; cancel(): void; destroy(): void };
