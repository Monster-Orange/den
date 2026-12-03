import type { Page } from "playwright-core";

export interface SettingsContractOptions {
  open: (page: Page) => Promise<void>;
  widths?: number[];
  panes?: string[];
  allowBodyPanes?: string[];
}

export interface SettingsContractResult {
  problems: string[];
  bodyPanes: string[];
  visited: string[];
}

export declare function settingsContract(page: Page, o: SettingsContractOptions): Promise<SettingsContractResult>;
export declare function expectSettingsContract(page: Page, o: SettingsContractOptions): Promise<SettingsContractResult>;
