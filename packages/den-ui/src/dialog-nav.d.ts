/**
 * The kit's Account / Settings pop-up: a side list of panes, a search box
 * and one section per pane, in a kit panel dialog (or as a page). The
 * same as Den Hub's dialogNav in look and behaviour.
 */
export interface DialogNavPane {
  id: string;
  title: string;
  /** The inside of a 24x24 <svg> (paths), the caller's own markup. */
  icon?: string;
  /** A caption over this row when it differs from the row before. */
  group?: string;
  /** HTML the caller escaped: a line under the pane's heading. */
  desc?: string;
  /** Extra words the search box matches for this pane. */
  terms?: string;
  /** HTML the caller escaped: the pane's content. */
  body?: string;
  /**
   * Rows the search box finds before the pane is drawn; a hit opens the
   * pane and flashes its [data-entry="<id>"] (waits up to 2 s for load()).
   */
  entries?: { id: string; label: string }[];
  /** A URL whose HTML replaces the body when the pane first shows. */
  lazy?: string;
}

export interface DialogNavWords {
  /** The search box's label and placeholder. */
  search: string;
  /** The side list's name. */
  list: string;
  close: string;
  /** The phone back link's label; {title} is the dialog's title. */
  back: string;
  /** No match; {q} is what was typed. */
  none: string;
  /** Asked before closing over an edited field; {field} is its label. */
  discard: string;
  discardYes: string;
  discardNo: string;
}

export interface DialogNavContext {
  id: string;
  label: string;
  href: string;
  current?: boolean;
  /**
   * Makes this item a group ("All projects") with a ▸/▾ toggle; the children sit indented
   * under it. Closed, only the current child shows; open, a filter box and a list that
   * scrolls inside itself. Open or closed is kept per browser (localStorage) and fires
   * "dn:context-group" ({group, open}). On a phone the drop-down puts them in an optgroup.
   */
  children?: DialogNavContext[];
  /** A group's open state before the saved one is read. Default closed. */
  open?: boolean;
  /** A group's filter placeholder. Default: the kit's "Filter projects". */
  filterLabel?: string;
}

export interface DialogNavContexts {
  /** Default: the kit's "Settings for". */
  label?: string;
  /** Names the saved open/closed state and the group ids ("settings"). */
  key?: string;
  items: DialogNavContext[];
  /** A small ghost button under the list: "+ <label>" ("New project"). */
  add?: { label: string; href: string };
  /** HTML the caller escaped: under the list. */
  extra?: string;
}

export interface DialogNavSpec {
  /** The dialog's id; parts follow (<id>-title, <id>-q, <id>-p-<pane>). */
  id: string;
  title: string;
  /** The URL query key that names the pane (?account=profile). */
  param: string;
  panes: DialogNavPane[];
  /** The pane shown first (default: the first). */
  current?: string;
  /** The page URL the pane links add ?<param>=<pane> to. */
  base: string;
  /** Close's link when there is no script. */
  closeHref: string;
  /** HTML the caller escaped: a status line over the panes. */
  notice?: string;
  /** HTML the caller escaped: under the side list (sign out). */
  foot?: string;
  /** The page's language for the kit's words (default "en"). */
  lang?: string;
  /**
   * "Settings for": the levels under the search box, above the panes (This Den, All projects,
   * each project). A list on wide screens, a select under 860 px. Each is
   * a link; "dn:context" ({id, href}, cancelable) fires before it goes.
   * Needs button.css for `add`.
   */
  contexts?: DialogNavContexts;
  /** The sidebar-only nav (Settings option D): replaces `contexts` and the pane list. */
  tree?: DialogNavTree;
  /** Default: the kit's words in that language. */
  words?: Partial<DialogNavWords>;
  /** Opened at a named pane (on a phone: the pane, not the list). */
  named?: boolean;
  /** "dialog": a kit panel <dialog class="dn">. "page": a region. */
  as?: "dialog" | "page";
}

/** The "Settings for" block alone (a page's own side list). Pure. */
export declare function contextsHtml(c: DialogNavContexts | null | undefined, lang?: string): string;

/** The whole pop-up as HTML, working with no script. Pure. */
export declare function dialogNavHtml(spec: DialogNavSpec): string;

export interface DialogNavOptions {
  /** The URL query key, the same as the spec's param. */
  param: string;
  /**
   * Where the dialog comes from: a URL that answers with HTML holding
   * <dialog class="dn">, or a function that returns that HTML or element.
   */
  src:
    | string
    | ((
        pane: string | null,
        /** The owned keys' values now ({project: "den"}); a URL src gets them as query. */
        context: Record<string, string>,
      ) => string | HTMLDialogElement | Promise<string | HTMLDialogElement>);
  /**
   * Clicks on these open it. Default: a[data-dn-open] whose value is the
   * param or a URL carrying ?<param>=, a[data-nav="<param>"], and for
   * "account" also a#den-ident, #den-ident a, a[data-den-account]. Two
   * pop-ups on one page hand over: opening one closes the other, Back once.
   */
  openers?: string;
  /**
   * Other query keys the pop-up owns (["project"]): kept in the URL while it
   * is open, taken from an opener's href and from a context's href, and
   * removed when it closes.
   */
  keys?: string[];
  /**
   * A "Settings for" switch inside the open pop-up rebuilds it in place
   * from src (default true); false: the link loads the page.
   */
  contextInPlace?: boolean;
  /** Opens at load when the URL carries ?<param>= (default true). */
  fromUrl?: boolean;
  /**
   * Draws a pane in the browser: called the first time a pane shows
   * whose body is empty or marked data-dn-load, and again on refresh().
   * The body has aria-busy until the promise settles.
   */
  load?: (pane: string, body: HTMLElement) => void | Promise<void>;
  /** The script's own words (loading, failed); default the kit's. */
  words?: { loading?: string; failed?: string; title?: string; close?: string };
  /** Called each time a dialog or a lazy pane is put on the page. */
  onMount?: (root: HTMLElement) => void;
  /** Called when src or a lazy pane fails (default: a console line). */
  onFail?: (url: string, why: string) => void;
}

export interface DialogNavOpenOptions {
  /** Focus goes back here on close. */
  opener?: Element | null;
  /** Push a history entry so Back closes it (default true). */
  push?: boolean;
  /** Scroll to and flash this [data-entry] inside the pane. */
  entry?: string;
  /** Open in this context: the owned keys' values ({project: "billing"}). */
  ctx?: Record<string, string | null | undefined>;
  /** Or take the pane and the owned keys from an address. */
  href?: string;
}

export interface DialogNav {
  open(pane?: string | null, opts?: DialogNavOpenOptions): Promise<void>;
  /** Asks first when a field was edited, unless force. */
  close(opts?: { force?: boolean }): void;
  /** Shows a pane in the open dialog. */
  show(pane: string, entry?: string): void;
  /** Drops the built dialog, so the next open builds it again. */
  reset(): void;
  /** Runs load() for the pane again (default: the current one). */
  refresh(pane?: string): Promise<void>;
  /** Replaces a pane's search entries (they change with live data). */
  entries(pane: string, list: { id: string; label: string }[]): void;
  /**
   * The open <dialog>, else null. It is a modal in the top layer: a
   * product's own pop-ups (a Radix portal) mount inside it, or use the
   * kit's dialogs, which stack over it.
   */
  dialog(): HTMLDialogElement | null;
  isOpen(): boolean;
  /** The open dialog's pane, else null. */
  current(): string | null;
  /** Takes off the listeners; closes it if open. */
  destroy(): void;
}

/**
 * The browser half: opens on clicks of the openers, as a modal, with the
 * pane in the URL; Esc, a backdrop click, Close and Back close it. Search,
 * arrow keys, lazy panes, data-dn-auto forms and the discard question.
 * Events on the <dialog>, bubbling: "dn:open", "dn:pane" ({pane}),
 * "dn:close".
 */
export declare function mountDialogNav(opts: DialogNavOptions): DialogNav;

/** Wires a page-form (as: "page") pop-up in place. */
export declare function hydrateDialogNav(
  root: HTMLElement,
  opts?: Pick<DialogNavOptions, "load" | "onMount" | "onFail">,
): void;

/** Wires a contextsHtml block outside the pop-up: the select goes to its option's href. */
/**
 * Wires every .dn-ctx in root (or root itself) when the host draws its own pop-up:
 * the group toggle, filter, keys, the phone drop-down, and "dn:context" (cancelable,
 * {id, href}) on a pick. Safe to call twice; the kit's own pop-up wires itself.
 * Styles: dialog-nav-contexts.css alone (dialog-nav.css imports it).
 */
export declare function hydrateContexts(root: Element | null): void;

/** A section in the side list: its pane id, its words, and its own address. */
export interface DialogNavTreePane {
  id: string;
  title: string;
  href: string;
}

/**
 * Settings option D (sidebar only, approved 2026-12-01): one side list holds
 * every level, then the projects; each opens in place to its sections, the
 * section shown is marked, and the header holds nothing. Products pass data;
 * the kit draws, sorts, searches and remembers what is open.
 */
export interface DialogNavTree {
  /** The levels above the projects, in order: This Den (Company in Hub), All projects. */
  levels: { id: string; label: string; sub?: string; panes: DialogNavTreePane[] }[];
  projects?: {
    /** "Projects". */
    label: string;
    /** Any order: the kit lists them A–Z. `color`: a CSS colour for the dot. `note`: "2 set here". */
    items: { id: string; label: string; color?: string; note?: string }[];
    /** Every project's sections. */
    panes: { id: string; title: string }[];
    /** A section's address: "{pane}" and "{project}" are filled in. */
    href: string;
    /** Project ids, most recent first: the Recent sort. The kit keeps the first order it sees while the pop-up is open, so clicking never reorders. */
    recent?: string[];
  };
  /** Where you are: a level's id, or "project" with `project`. */
  level: string;
  project?: string;
}

export declare function treeScope(t: DialogNavTree | null | undefined): { label: string; color?: string } | null;
