import type { Page } from "playwright-core";

export interface DialogContractOptions {
  open: (page: Page) => Promise<void>;
  sizes?: [number, number][];
}

export interface DialogContractResult {
  problems: string[];
}

export declare function frameProblems(page: Page): Promise<string[]>;
export declare function dialogContract(page: Page, o: DialogContractOptions): Promise<DialogContractResult>;
export declare function expectDialogContract(page: Page, o: DialogContractOptions): Promise<DialogContractResult>;
