export interface DialogNavPane {
  id: string;
  title: string;
  icon?: string;
  group?: string;
  desc?: string;
  terms?: string;
  body?: string;
  entries?: { id: string; label: string }[];
  lazy?: string;
}

export interface DialogNavWords {
  search: string;
  list: string;
  close: string;
  back: string;
  none: string;
  discard: string;
  discardYes: string;
  discardNo: string;
}

export interface DialogNavContext {
  id: string;
  label: string;
  href: string;
  current?: boolean;
  children?: DialogNavContext[];
  open?: boolean;
  filterLabel?: string;
}

export interface DialogNavContexts {
  label?: string;
  key?: string;
  items: DialogNavContext[];
  add?: { label: string; href: string };
  extra?: string;
}

export interface DialogNavSpec {
  id: string;
  title: string;
  param: string;
  panes: DialogNavPane[];
  current?: string;
  base: string;
  closeHref: string;
  notice?: string;
  foot?: string;
  lang?: string;
  contexts?: DialogNavContexts;
  tree?: DialogNavTree;
  words?: Partial<DialogNavWords>;
  named?: boolean;
  as?: "dialog" | "page";
}

export declare function contextsHtml(c: DialogNavContexts | null | undefined, lang?: string): string;

export declare function dialogNavHtml(spec: DialogNavSpec): string;

export interface DialogNavOptions {
  param: string;
  src:
    | string
    | ((
        pane: string | null,
        context: Record<string, string>,
      ) => string | HTMLDialogElement | Promise<string | HTMLDialogElement>);
  openers?: string;
  keys?: string[];
  contextInPlace?: boolean;
  fromUrl?: boolean;
  load?: (pane: string, body: HTMLElement) => void | Promise<void>;
  words?: { loading?: string; failed?: string; title?: string; close?: string };
  onMount?: (root: HTMLElement) => void;
  onFail?: (url: string, why: string) => void;
}

export interface DialogNavOpenOptions {
  opener?: Element | null;
  push?: boolean;
  entry?: string;
  ctx?: Record<string, string | null | undefined>;
  href?: string;
}

export interface DialogNav {
  open(pane?: string | null, opts?: DialogNavOpenOptions): Promise<void>;
  close(opts?: { force?: boolean }): void;
  show(pane: string, entry?: string): void;
  reset(): void;
  refresh(pane?: string): Promise<void>;
  entries(pane: string, list: { id: string; label: string }[]): void;
  dialog(): HTMLDialogElement | null;
  isOpen(): boolean;
  current(): string | null;
  destroy(): void;
}

export declare function mountDialogNav(opts: DialogNavOptions): DialogNav;

export declare function hydrateDialogNav(
  root: HTMLElement,
  opts?: Pick<DialogNavOptions, "load" | "onMount" | "onFail">,
): void;

export declare function hydrateContexts(root: Element | null): void;

export interface DialogNavTreePane {
  id: string;
  title: string;
  href: string;
  terms?: string;
  entries?: { id: string; label: string; terms?: string }[];
}

export interface DialogNavTree {
  levels: { id: string; label: string; sub?: string; panes: DialogNavTreePane[] }[];
  projects?: {
    label: string;
    items: { id: string; label: string; color?: string; note?: string }[];
    panes: { id: string; title: string; terms?: string; entries?: { id: string; label: string; terms?: string }[] }[];
    href: string;
    recent?: string[];
  };
  level: string;
  project?: string;
}

export declare function treeScope(t: DialogNavTree | null | undefined): { label: string; color?: string } | null;
