import type { DialogNav, DialogNavPane } from "./dialog-nav.js";
import type { SettingRowOptions } from "./setting-row.js";
import type { SettingFieldOptions } from "./setting-field.js";
import type { ListRowOptions } from "./list-row.js";

/**
 * The Settings and Account pop-up shell, the same in Den and Hub. The kit
 * draws all of it: the title "<kind> · <level>", search, the "Settings for"
 * switcher (levels, projects nested under All projects), the level's pane
 * list, the foot link (Account ↗ / Settings ↗), the kit ✕, and the phone
 * list-then-pane with its drop-down. A product passes data only.
 */

/** One level of the switcher: This Den / Company, All projects, one project. */
export interface ShellLevel {
  id: string;
  /** The product's words, already translated. */
  label: string;
  /** This level's URL (no script: a plain link; with script: switches in place). */
  href: string;
  /** Projects under All projects (the group that collapses and filters). */
  children?: ShellLevel[];
}

/** A row in a pane: one of the kit's row kinds. The product never draws its own. */
export type ShellRow =
  | ({ kind: "toggle" } & SettingRowOptions)
  | ({ kind: "text" } & SettingFieldOptions)
  | ({ kind: "picker" } & ShellPickerRow)
  | ({ kind: "list" } & ShellListRow)
  | { kind: "note"; id: string; html: string };

export interface ShellPickerRow {
  id: string;
  name?: string;
  label: string;
  help?: string;
  /** Radios up to 6 options, a select past that. */
  options: { value: string; label: string; hint?: string }[];
  value: string;
  readOnly?: boolean;
  form?: { action: string; method?: string; csrf?: string; field?: string } | null;
}

export interface ShellListRow {
  id: string;
  label: string;
  help?: string;
  rows: ListRowOptions[];
  /** The kit pager's next/previous links; they load inside the pane. */
  pager?: { prev?: string; next?: string; label?: string };
  /** "+ Add …" under the list (a ghost button). */
  add?: { label: string; href: string };
  empty?: string;
}

export interface ShellPane extends Omit<DialogNavPane, "body"> {
  /** The pane's content as kit rows (preferred). */
  rows?: ShellRow[];
  /**
   * Escaped HTML for a pane the row kinds can't hold yet (sign-in steps).
   * Each use is listed by assertSettingsShell; the list must shrink.
   */
  body?: string;
}

export interface SettingsShellSpec {
  /** "settings" or "account": the URL key (?settings=<pane>) and the title. */
  kind: "settings" | "account";
  /** The pop-up's title before " · <level>" (the product's words). */
  title: string;
  /** Levels for the switcher; Account passes none. */
  levels?: ShellLevel[];
  /** The current level's id (a project's id when one is chosen). */
  level?: string;
  /** The current level's panes, in order; `group` captions them. */
  panes: ShellPane[];
  /** The pane shown (unknown: the first). */
  current?: string;
  /** The foot link: Account ↗ from Settings, Settings ↗ from Account. */
  link?: { label: string; href: string };
  /** Where the page form's Close goes, and the base for pane links. */
  base: string;
  closeHref: string;
  /** "dialog" (default) or "page": the same markup works with no script. */
  as?: "dialog" | "page";
  lang?: string;
  /** Words the kit doesn't own, already translated. */
  words?: { settingsFor?: string; filter?: string };
}

/** Pure: server-safe HTML. Hub renders it in Hono, Den in its page module. */
export declare function settingsShellHtml(spec: SettingsShellSpec): string;
/** Only the panes (for a fetch that asks for x-dn-pane: 1). */
export declare function settingsPanesHtml(spec: SettingsShellSpec): string;

export interface SettingsShellOptions {
  kind: "settings" | "account";
  /**
   * The level's spec. A string is a URL: the kit fetches it with
   * x-dn-pane: 1 and the level's query (?project=…), and the server answers
   * with settingsShellHtml. The client holds no panes it wasn't sent.
   */
  src: string | ((pane: string, ctx: Record<string, string>) => SettingsShellSpec | Promise<SettingsShellSpec>);
  /** Extra URL keys the level owns (default ["project"]). */
  keys?: string[];
  /** Openers besides the kit's defaults (a[data-nav="settings"], #den-ident). */
  openers?: string;
  /**
   * A row form posts with fetch and its answer replaces the pane in place,
   * errors inline, focus kept. A redirect off this origin (OAuth) loads the
   * whole page. Return false to let a form post the old way.
   */
  onForm?: (form: HTMLFormElement) => boolean | void;
  /** Runs after each pane is drawn (hydrate product parts there). */
  onPane?: (pane: string, body: Element) => void;
}

export interface SettingsShell extends DialogNav {
  /** Load a URL's HTML into the current pane (pagers, a host's own swap). */
  load(url: string): Promise<void>;
}

export declare function mountSettingsShell(o: SettingsShellOptions): SettingsShell;

/**
 * The contract both products run on their own data (jest + jsdom or a
 * browser): the root is the kit's shell, every row is a kit row kind, and
 * no product nav, list, header or ✕ is inside. Returns the panes that still
 * use `body` so a test can pin that list.
 */
export declare function assertSettingsShell(root: Element): { bodyPanes: string[] };
