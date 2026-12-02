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
  | ({ kind: "toggle"; /** A personal preference: a switch that saves on change through onChange, with no Save button and no who/last line, only Saving…/Saved/error. */ instant?: boolean } & SettingRowOptions)
  | ({ kind: "multipicker" } & ShellMultiPickerRow)
  | ({ kind: "toggles" } & ShellTogglesRow)
  | ({ kind: "text" } & ShellTextRow)
  | ({ kind: "picker" } & ShellPickerRow)
  | ({ kind: "pickers" } & ShellPickersRow)
  | ShellFormRow
  | ({ kind: "action" } & ShellActionRow)
  | ({ kind: "list" } & ShellListRow)
  | ({ kind: "order" } & ShellOrderRow)
  | ({ kind: "swatch" } & ShellSwatchRow)
  | ({ kind: "searchpicker" } & ShellSearchPickerRow)
  | { kind: "note"; id: string; html: string; attrs?: Record<string, string> };

/**
 * Many chosen items as removable chips; "+ Add" opens a filterable list in
 * the product's groups (chosen items greyed). onChange(id, string[]) on each
 * add or remove; an unknown value shows as its raw token.
 */
export interface ShellMultiPickerRow {
  id: string;
  label: string;
  help?: string;
  value: string[];
  /** `tag`: the kind, shown on each chip ("Project", "Repo"); a token with no item takes its group's tag by prefix ("repo:"). */
  groups: { id?: string; label: string; tag?: string; items: { value: string; label: string; hint?: string }[] }[];
  /** Last known names for chosen tokens that no longer match an item: drawn with their kind tag and "(gone)". */
  names?: Record<string, string>;
  /** "+ <addLabel>" (default: the kit's "Add"). */
  addLabel?: string;
  filterLabel?: string;
  /** Shown when nothing is chosen (default: the kit's "None yet"). */
  empty?: string;
  readOnly?: boolean;
  free?: boolean;
}

/** Grouped switches; onChange(id, string[]) carries the values that are on. */
export interface ShellTogglesRow {
  id: string;
  name?: string;
  label: string;
  help?: string;
  value: string[];
  /**
   * A labelled group folds: its header shows "<on> of <n> on", and it is open
   * when any switch in it is on (or `open`). `badge`: a short tag after the
   * label ("Set here").
   */
  groups: { label?: string; open?: boolean; items: { value: string; label: string; help?: string; badge?: string }[] }[];
  readOnly?: boolean;
}

type ShellForm = { action: string; method?: string; csrf?: string; field?: string; hidden?: Record<string, string> };

/** One text or number field. With `form`, it posts (one Save); without, setting-field draws it. */
export interface ShellTextRow extends Omit<SettingFieldOptions, "label" | "help" | "placeholder" | "error" | "save" | "type"> {
  label: string;
  help?: string;
  placeholder?: string;
  type?: "text" | "number" | "password";
  /** After a number box: "px". */
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  /** Drawn at once (aria-invalid, aria-describedby). */
  error?: string;
  save?: string;
  /** A textarea (`rows` lines, default 4). */
  multiline?: boolean;
  rows?: number;
  required?: boolean;
  maxLength?: number;
  counter?: boolean;
  mono?: boolean;
  autofocus?: boolean;
  form?: ShellForm | null;
  saved?: boolean;
}

export interface ShellFormGroup {
  kind: "group";
  label: string;
  help?: string;
  id?: string;
}

export interface ShellFormValue {
  kind: "value";
  id: string;
  label: string;
  value: string;
  help?: string;
  mono?: boolean;
}

/** Several fields with one primary button: name + short name, login + role. */
export interface ShellFormRow extends ShellForm {
  kind: "form";
  id: string;
  label?: string;
  help?: string;
  rows: (({ kind: "text" } & ShellTextRow) | ({ kind: "picker" } & ShellPickerRow) | ({ kind: "toggle" } & SettingRowOptions) | ({ kind: "toggles" } & ShellTogglesRow) | ({ kind: "multipicker"; name?: string } & ShellMultiPickerRow) | ShellFormGroup | ShellFormValue)[];
  /** The button's words (default: the kit's Save). */
  submit?: string;
  /**
   * A Cancel beside Save (Save stays last). `href` is a link (`inPane`: it
   * loads in the pane); else a button that fires dn:action {action: "cancel"}.
   */
  cancel?: { label?: string; href?: string; inPane?: boolean; action?: string };
  aside?: { label: string; formAction?: string; action?: string; danger?: boolean; confirm?: ShellButton["confirm"] };
  danger?: boolean;
  /** A whole-form error (role=alert). */
  error?: string;
  /** The kit's savestate form key (data-ss-form). */
  saveState?: string;
  saved?: boolean;
  status?: string;
  attrs?: Record<string, string>;
}

/** A button the kit draws. `form` posts; `href` goes; else it fires dn:action {action, row}. */
export interface ShellButton {
  label: string;
  action?: string;
  href?: string;
  form?: ShellForm;
  danger?: boolean;
  primary?: boolean;
  /** Drawn but not usable (↑ on the first row): a real disabled button. */
  disabled?: boolean;
  switch?: boolean;
  checked?: boolean;
  /** Ask first (the kit's askConfirm). `steps` asks each in turn. */
  confirm?: { title?: string; body?: string; okLabel?: string; danger?: boolean; steps?: { title?: string; body?: string; okLabel?: string }[] };
  attrs?: Record<string, string>;
}

/** Restart, Pair, Connect to Hub, a project's Delete: words, a status, buttons. */
export interface ShellActionRow {
  id: string;
  label: string;
  help?: string;
  status?: string;
  failed?: boolean;
  buttons: ShellButton[];
  refresh?: { every?: number; on?: string };
}

export interface ShellSearchPickerRow {
  id: string;
  label: string;
  help?: string;
  value: string | null;
  groups: { id?: string; label: string; tag?: string; items: { value: string; label: string; hint?: string }[] }[];
  placeholder?: string;
  clearLabel?: string;
  empty?: string;
  readOnly?: boolean;
  refresh?: { every?: number; on?: string };
}

export interface ShellSwatchRow {
  id: string;
  name?: string;
  label: string;
  help?: string;
  value: string | null;
  auto?: { label: string; value: string };
  options: { value: string; label: string }[];
  readOnly?: boolean;
  refresh?: { every?: number; on?: string };
}

export interface ShellOrderRow {
  id: string;
  label: string;
  help?: string;
  items: { value: string; label: string; hint?: string }[];
  reset?: { label: string };
  refresh?: { every?: number; on?: string };
}

export interface ShellPickerRow {
  id: string;
  name?: string;
  label: string;
  help?: string;
  /**
   * Default: segmented for up to 4 short labels with no hints, radios up
   * to 6, a select past that. `hint` draws as a small tag ("terminal").
   */
  options: { value: string; label: string; hint?: string; disabled?: boolean }[];
  style?: "seg" | "radio" | "select";
  /** Escaped HTML under the choice (Theme's swatches): a listed exception, like `body`. */
  preview?: string;
  value: string;
  readOnly?: boolean;
  /** Where the value comes from ("Default: X (All projects)"). */
  source?: string;
  error?: string;
  /** With a form, it posts on change (a Save shows with no script). */
  form?: ShellForm | null;
  saved?: boolean;
  required?: boolean;
}

/** One label, many name → select lines (Per-language IDE). Each item saves as onChange(item.id, value). */
export interface ShellPickersRow {
  id: string;
  label: string;
  help?: string;
  readOnly?: boolean;
  items: { id: string; name?: string; label: string; value: string; options: { value: string; label: string; hint?: string; disabled?: boolean }[] }[];
}

export interface ShellListRow {
  id: string;
  label: string;
  help?: string;
  labelHidden?: boolean;
  more?: { label: string; href: string; external?: boolean; attrs?: Record<string, string> };
  move?: boolean;
  rows: (ListRowOptions & { id?: string; actions?: ShellButton[] })[];
  /** The kit pager's next/previous links; they load inside the pane. */
  pager?: { prev?: string; next?: string; label?: string };
  /** "+ Add …" under the list: a link, or an inline form that opens in place. */
  add?: { label: string; href: string; kind?: undefined } | (ShellFormRow & { label: string });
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
  levels?: ShellLevel[];
  nav?: import("./dialog-nav.js").DialogNavTree;
  named?: boolean;
  saved?: boolean | string;
  /** The current level's id (a project's id when one is chosen). */
  level?: string;
  /** The current level's panes, in order; `group` captions them. */
  panes: ShellPane[];
  /** The pane shown (unknown: the first). */
  current?: string;
  /**
   * The foot link(s): Account ↗ from Settings, Settings ↗ from Account, and
   * more for an admin ("Settings ↗ · Hub admin ↗"). `open: false` makes a
   * plain link (a page outside the pop-up).
   */
  link?: ShellLink | ShellLink[];
  /** Where the page form's Close goes, and the base for pane links. */
  base: string;
  closeHref: string;
  /** "dialog" (default) or "page": the same markup works with no script. */
  as?: "dialog" | "page";
  lang?: string;
  /** A notice at the top of the current pane (role=status): "Saved", "Guest added". */
  notice?: string;
  /** Words the kit doesn't own, already translated. */
  words?: { settingsFor?: string; filter?: string; /** Default for kind "settings": the kit's "Search settings". */ search?: string };
}

export interface ShellLink {
  label: string;
  href: string;
  open?: boolean;
}

/** Pure: server-safe HTML. Hub renders it in Hono, Den in its page module. */
export declare function settingsShellHtml(spec: SettingsShellSpec): string;
/**
 * One pane's body (default: spec.current): the answer to a lazy pane, a
 * pager link or a form post, which the kit fetches with x-dn-pane: 1.
 * A full settingsShellHtml answer works too: the kit takes that pane.
 * To leave the site after a post (OAuth), answer 200 with x-dn-leave: <url>.
 */
export declare function settingsPaneHtml(spec: SettingsShellSpec, paneId?: string): string;

export interface SettingsShellOptions {
  kind: "settings" | "account";
  /**
   * The level's spec. A string is a URL: the kit fetches it with the
   * pane and the level's query (?settings=…&project=…), and the server
   * answers with settingsShellHtml({as: "dialog"}). The client holds no
   * panes it wasn't sent. Links with data-dn-open="<url>" inside switch
   * the level or kind in place; they never stack.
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
  /** Runs after the first draw and each pane shown or swapped (hydrate product parts there). */
  onPane?: (pane: string, body: Element) => void;
  onFail?: (url: string, why: string) => void;
  refreshRow?: (id: string) => Promise<ShellRow | null | undefined>;
  onSubmit?: (rowId: string, form: HTMLFormElement, submitter: HTMLElement | null) => Promise<false | void | { said?: string; redraw?: boolean }> | false | void | { said?: string; redraw?: boolean };
  /**
   * Saves rows that have no `form` (Den's JSON POST): toggle, text, picker,
   * number, pickers items, and toggles/multipicker (a string[]). Resolve when saved; reject (an Error with the
   * words to show) and the kit shows it on the row. The row stays in the pane.
   */
  onChange?: (id: string, value: unknown, el: Element) => Promise<unknown> | unknown;
  validate?: (id: string, value: string) => string | null | undefined | Promise<string | null | undefined>;
  /** false: don't open from ?<kind>= when mounted (the product opens it). Either way, open() for a pane already being built returns the same promise; it never stacks a second pop-up. */
  fromUrl?: boolean;
}

export interface SettingsShell extends DialogNav {
  /** Load a URL's HTML into the current pane (pagers, a host's own swap). */
  load(url: string): Promise<void>;
}
/*
 * Search and ?at=<entry> read [data-entry] in every pane, body panes too,
 * and each row's id/label is a search entry before its pane is drawn.
 */

export declare function mountSettingsShell(o: SettingsShellOptions): SettingsShell;

export declare function updateField(
  root: ParentNode,
  id: string,
  patch: {
    options?: ShellPickerRow["options"];
    value?: string;
    error?: string | null;
    ask?: { text: string; buttons: { label: string; action: string; primary?: boolean }[] } | null;
  },
): boolean;

export type FormDialogAnswer = void | { errors?: Record<string, string> };

export declare function saveErrorHtml(lang: string, text: string): string;
export declare function formDialog(
  spec: { id?: string; title: string; subtitle?: string; lang?: string; form: Omit<ShellFormRow, "kind" | "id" | "action"> & { id?: string; action?: string } },
  o?: {
    onSubmit?: (data: FormData, ctx: { form: HTMLFormElement; submitter: HTMLElement | null; dialog: HTMLDialogElement }) => FormDialogAnswer | Promise<FormDialogAnswer>;
    validate?: SettingsShellOptions["validate"];
    onAction?: (action: string, row: string | undefined, e: CustomEvent) => void;
    opener?: HTMLElement;
  },
): {
  dialog: HTMLDialogElement;
  form: HTMLFormElement;
  closed: Promise<{ data: FormData; submitter: HTMLElement | null; result?: unknown } | null>;
  close(): void;
  update(id: string, patch: Parameters<typeof updateField>[2]): boolean;
};

/**
 * The contract both products run on their own data (jest + jsdom or a
 * browser): the root is the kit's shell, every row is a kit row kind, and
 * no product nav, list, header or ✕ is inside. Returns the panes that still
 * use `body` so a test can pin that list.
 */
export declare function assertSettingsShell(root: Element): { bodyPanes: string[]; previews: string[] };
export declare const SHELL_KINDS: string[];
export declare function settingsShellProblems(shell: Element, kinds: string[]): { bad: string[]; bodyPanes: string[]; previews: string[] };
