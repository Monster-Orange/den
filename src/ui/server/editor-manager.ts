
import * as fs from "fs";
import { spawnSync } from "child_process";
import { detectStackConfig } from "../../ui/cli/init.js";

import {
  KNOWN_EDITORS,
  KNOWN_TERMINALS,
  SUPPORTED_LANGUAGES,
  isKnownEditorKey,
  isKnownTerminalKey,
} from "../../shared/editor-catalog.js";

export { SUPPORTED_LANGUAGES, isKnownEditorKey, isKnownTerminalKey };

export const JETBRAINS_EDITORS = new Set(["webstorm", "idea"]);



export class EditorManager {
  resolveEditorCmd(key: string): string | null {
    const editor = KNOWN_EDITORS.find((e) => e.key === key);
    if (!editor) return null;
    for (const p of editor.paths) {
      if (fs.existsSync(p)) return p;
    }
    try {
      const result = spawnSync("which", [editor.binName], {
        encoding: "utf-8",
      });
      const found = result.stdout?.trim();
      if (found && fs.existsSync(found)) return found;
    } catch {
      /* empty */
    }
    return null;
  }

  resolveTerminalApp(key: string): string | null {
    const terminal = KNOWN_TERMINALS.find((t) => t.key === key);
    if (!terminal) return null;
    for (const p of terminal.appPaths) {
      if (fs.existsSync(p)) return terminal.appName;
    }
    return null;
  }

  listEditors(): Array<{
    key: string;
    name: string;
    terminal: boolean;
    available: boolean;
  }> {
    return KNOWN_EDITORS.map((e) => ({
      key: e.key,
      name: e.name,
      terminal: e.terminal,
      available: !!this.resolveEditorCmd(e.key),
    }));
  }

  listTerminals(): Array<{ key: string; name: string; available: boolean }> {
    return KNOWN_TERMINALS.map((t) => ({
      key: t.key,
      name: t.name,
      available: !!this.resolveTerminalApp(t.key),
    }));
  }

  isTerminalEditor(key: string): boolean {
    return KNOWN_EDITORS.find((e) => e.key === key)?.terminal ?? false;
  }

  isKnownEditor(key: string): boolean {
    return KNOWN_EDITORS.some((e) => e.key === key);
  }

  isKnownTerminal(key: string): boolean {
    return KNOWN_TERMINALS.some((t) => t.key === key);
  }

  resolveEditorForRepo(
    repoPath: string,
    defaultEditor: string | undefined,
    languageOverrides: Record<string, string> | undefined,
    workspaceEditor?: string,
  ): string | undefined {
    if (languageOverrides && Object.keys(languageOverrides).length > 0) {
      const stack = detectStackConfig(repoPath);
      const lang = stack?.language;
      if (lang && languageOverrides[lang]) {
        return languageOverrides[lang];
      }
    }
    if (workspaceEditor) {
      return workspaceEditor;
    }
    return defaultEditor;
  }
}
