import type { Page } from "playwright-core";

export interface SettingsContractOptions {
  open: (page: Page) => Promise<void>;
  widths?: number[];
  panes?: string[];
  allowBodyPanes?: string[];
  footer?: { labels: string[]; lines?: Record<number, number> };
}

export interface SettingsContractResult {
  problems: string[];
  bodyPanes: string[];
  visited: string[];
}

export declare function footerOf(page: Page, sel?: string): Promise<{ labels: string[]; lines: number; reports: number; reportFirst: boolean; clipped: string[]; outside: string[]; overlaps: string[]; short: number }>;
export declare function settingsContract(page: Page, o: SettingsContractOptions): Promise<SettingsContractResult>;
export declare function expectSettingsContract(page: Page, o: SettingsContractOptions): Promise<SettingsContractResult>;
export declare function watchPageErrors(page: Page): () => string[];
