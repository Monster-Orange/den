import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { readUserConfig } from "../../shared/den-config.js";
import { lookupTab, recordTab, forgetTab } from "../../sessions/cli-tabs.js";
import {
  closeTab,
  openTab,
  resolveTerminalApp,
} from "../../sessions/terminal/tabs.js";

export function serviceTab<R>(o: {
  address: string;
  cwd: string;
  env: Record<string, string>;
  onLine: (line: string) => void;
  closeAsync: (code: number) => void;
  dummy: () => R;
}) {
  const { address, cwd, env, onLine, closeAsync, dummy } = o;
  const closeExistingTab = (): void => {
    const existing = lookupTab(address);
    if (!existing) return;
    try {
      closeTab(existing.tabId, existing.terminalApp);
      forgetTab(address);
    } catch (error) {
      onLine(`Warning: ${(error as Error).message}`);
    }
  };

  const openCommandInTab = (commandToOpen: string) => {
    try {
      const terminalApp = resolveTerminalApp(readUserConfig().terminal);
      const tab = openTab({
        cmd: commandToOpen,
        cwd,
        label: address,
        terminalApp,
        env,
      });
      recordTab(address, {
        ...tab,
        cwd,
        command: commandToOpen,
      });
      onLine(
        `-> opened ${tab.terminalApp === "iterm2" ? "iTerm2" : "Terminal"} tab for ${address}`,
      );
      closeAsync(0);
      return {
        proc: new EventEmitter() as unknown as ChildProcess,
        detachable: false,
        interactive: false,
        tab,
      };
    } catch (error) {
      onLine(`Error: ${(error as Error).message}`);
      closeAsync(1);
      return dummy();
    }
  };

  return { closeExistingTab, openCommandInTab };
}
