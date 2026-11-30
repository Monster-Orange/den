import type { UserConfig } from "../shared/den-config.js";

export const EDITOR_OPENS = ["vscode", "cursor", "zed", "none"] as const;
export type EditorOpen = (typeof EDITOR_OPENS)[number];
export const EDITOR_OPEN_DEFAULT: EditorOpen = "none";

const isEditorOpen = (v: unknown): v is EditorOpen =>
  typeof v === "string" && (EDITOR_OPENS as readonly string[]).includes(v);

export function editorOpen(user: UserConfig): EditorOpen {
  const v = user.editor_open;
  return isEditorOpen(v) ? v : EDITOR_OPEN_DEFAULT;
}

export function patchEditorOpen(
  user: UserConfig,
  v: unknown,
): { ok: true } | { ok: false; error: string } {
  if (v !== null && !isEditorOpen(v))
    return {
      ok: false,
      error: `editor_open must be one of ${EDITOR_OPENS.map((e) => `"${e}"`).join(", ")}, or null`,
    };
  if (v === null) delete user.editor_open;
  else user.editor_open = v;
  return { ok: true };
}
