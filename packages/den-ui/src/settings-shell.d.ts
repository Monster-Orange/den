import type { DialogNav, DialogNavPane } from "./dialog-nav.js";
import type { SettingRowOptions, SettingLineOptions } from "./setting-row.js";
import type { SettingFieldOptions } from "./setting-field.js";
import type { ListRowOptions } from "./list-row.js";


export interface ShellLevel {
  id: string;
  label: string;
  href: string;
  children?: ShellLevel[];
}

export type ShellRow = { terms?: string; heading?: string; alert?: boolean; fold?: string } & (
  | ({ more?: boolean } & (
      | ({ kind: "toggle"; instant?: boolean } & SettingRowOptions)
      | ({ kind: "multipicker" } & ShellMultiPickerRow)
      | ({ kind: "toggles" } & ShellTogglesRow)
      | ({ kind: "text" } & ShellTextRow)
      | ({ kind: "picker" } & ShellPickerRow)
      | ({ kind: "pickers" } & ShellPickersRow)
      | ShellFormRow
      | ({ kind: "action" } & ShellActionRow)
      | ({ kind: "order" } & ShellOrderRow)
      | ({ kind: "swatch" } & ShellSwatchRow)
      | ({ kind: "searchpicker" } & ShellSearchPickerRow)
      | { kind: "note"; id: string; html: string; attrs?: Record<string, string> }
    ))
  | ({ kind: "list"; more?: boolean | ShellListMore } & Omit<ShellListRow, "more">)
);

export interface ShellMultiPickerRow extends SettingLineOptions {
  id: string;
  label: string;
  help?: string;
  value: string[];
  groups: { id?: string; label: string; tag?: string; items: { value: string; label: string; hint?: string }[] }[];
  names?: Record<string, string>;
  addLabel?: string;
  filterLabel?: string;
  empty?: string;
  readOnly?: boolean;
  free?: boolean;
}

export interface ShellTogglesRow extends SettingLineOptions {
  id: string;
  name?: string;
  label: string;
  help?: string;
  value: string[];
  groups: { label?: string; open?: boolean; items: { value: string; label: string; help?: string; badge?: string }[] }[];
  readOnly?: boolean;
}

type ShellForm = { action: string; method?: string; csrf?: string; field?: string; hidden?: Record<string, string> };

export interface ShellTextRow extends Omit<SettingFieldOptions, "label" | "help" | "placeholder" | "error" | "save" | "type"> {
  label: string;
  help?: string;
  placeholder?: string;
  type?: "text" | "number" | "password";
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  error?: string;
  save?: string;
  multiline?: boolean;
  rows?: number;
  required?: boolean;
  maxLength?: number;
  counter?: boolean;
  mono?: boolean;
  code?: number[];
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

export interface ShellFormRow extends ShellForm, SettingLineOptions {
  kind: "form";
  id: string;
  label?: string;
  help?: string;
  rows: (({ kind: "text" } & ShellTextRow) | ({ kind: "picker" } & ShellPickerRow) | ({ kind: "toggle" } & SettingRowOptions) | ({ kind: "toggles" } & ShellTogglesRow) | ({ kind: "multipicker"; name?: string } & ShellMultiPickerRow) | ShellFormGroup | ShellFormValue)[];
  submit?: string;
  cancel?: { label?: string; href?: string; inPane?: boolean; action?: string };
  aside?: { label: string; formAction?: string; action?: string; danger?: boolean; confirm?: ShellButton["confirm"] };
  danger?: boolean;
  error?: string;
  saveState?: string;
  saved?: boolean;
  status?: string;
  attrs?: Record<string, string>;
}

export interface ShellButton {
  label: string;
  action?: string;
  href?: string;
  form?: ShellForm;
  danger?: boolean;
  primary?: boolean;
  disabled?: boolean;
  switch?: boolean;
  checked?: boolean;
  confirm?: { title?: string; body?: string; okLabel?: string; danger?: boolean; steps?: { title?: string; body?: string; okLabel?: string }[] };
  attrs?: Record<string, string>;
}

export interface ShellActionRow {
  id: string;
  label: string;
  help?: string;
  status?: string;
  failed?: boolean;
  buttons: ShellButton[];
  refresh?: { every?: number; on?: string };
}

export interface ShellSearchPickerRow extends SettingLineOptions {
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

export interface ShellSwatchRow extends SettingLineOptions {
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

export interface ShellOrderRow extends SettingLineOptions {
  id: string;
  label: string;
  help?: string;
  items: { value: string; label: string; hint?: string }[];
  reset?: { label: string };
  refresh?: { every?: number; on?: string };
}

export interface ShellPickerRow extends SettingLineOptions {
  id: string;
  name?: string;
  label: string;
  help?: string;
  options: { value: string; label: string; hint?: string; disabled?: boolean }[];
  style?: "seg" | "radio" | "select";
  preview?: string;
  value: string;
  readOnly?: boolean;
  source?: string;
  error?: string;
  form?: ShellForm | null;
  saved?: boolean;
  required?: boolean;
}

export interface ShellPickersRow extends SettingLineOptions {
  id: string;
  label: string;
  help?: string;
  readOnly?: boolean;
  items: { id: string; name?: string; label: string; value: string; options: { value: string; label: string; hint?: string; disabled?: boolean }[] }[];
}

export interface ShellListMore {
  label: string;
  href: string;
  external?: boolean;
  attrs?: Record<string, string>;
}

export interface ShellListRow {
  id: string;
  label: string;
  help?: string;
  labelHidden?: boolean;
  more?: ShellListMore;
  move?: boolean;
  rows: (ListRowOptions & { id?: string; actions?: ShellButton[] })[];
  pager?: { prev?: string; next?: string; label?: string };
  add?: { label: string; href: string; kind?: undefined } | (ShellFormRow & { label: string });
  empty?: string;
}

export interface ShellPane extends Omit<DialogNavPane, "body"> {
  rows?: ShellRow[];
  body?: string;
}

export interface SettingsShellSpec {
  kind: "settings" | "account";
  title: string;
  levels?: ShellLevel[];
  nav?: import("./dialog-nav.js").DialogNavTree;
  named?: boolean;
  saved?: boolean | string;
  level?: string;
  panes: ShellPane[];
  current?: string;
  link?: ShellLink | ShellLink[];
  base: string;
  closeHref: string;
  as?: "dialog" | "page";
  lang?: string;
  notice?: string;
  words?: { settingsFor?: string; filter?: string; search?: string };
}

export interface ShellLink {
  label: string;
  href: string;
  open?: boolean;
}

export declare function settingsShellHtml(spec: SettingsShellSpec): string;
export declare function settingsPaneHtml(spec: SettingsShellSpec, paneId?: string): string;

export interface SettingsShellOptions {
  kind: "settings" | "account";
  src: string | ((pane: string | null, ctx: Record<string, string>) => SettingsShellSpec | Promise<SettingsShellSpec>);
  keys?: string[];
  openers?: string;
  onForm?: (form: HTMLFormElement) => boolean | void;
  onPane?: (pane: string, body: Element) => void;
  onFail?: (url: string, why: string) => void;
  refreshRow?: (id: string) => Promise<ShellRow | null | undefined>;
  onSubmit?: (rowId: string, form: HTMLFormElement, submitter: HTMLElement | null) => Promise<false | void | { said?: string; redraw?: boolean }> | false | void | { said?: string; redraw?: boolean };
  footer?: boolean;
  onChange?: (id: string, value: unknown, el: Element) => Promise<unknown> | unknown;
  validate?: (id: string, value: string) => string | null | undefined | Promise<string | null | undefined>;
  fromUrl?: boolean;
  words?: { loading?: string; failed?: string; title?: string; close?: string };
}

export interface SettingsShell extends DialogNav {
  load(url: string): Promise<void>;
}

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

export declare function assertSettingsShell(root: Element): { bodyPanes: string[]; previews: string[] };
export declare const SHELL_KINDS: string[];
export declare function settingsShellProblems(shell: Element, kinds: string[]): { bad: string[]; bodyPanes: string[]; previews: string[] };
export declare function footerHtml(lang: string): string;
export declare function changedField(root: ParentNode): HTMLElement | null;
export declare function settleFields(root: ParentNode, keep: boolean): void;
