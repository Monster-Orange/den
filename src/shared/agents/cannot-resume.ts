import type { AgentRecord } from "./records.js";
import { getRuntime } from "./runtime.js";

const START = "can't be resumed: Den can't find ";

export const runtimeName = (rec: AgentRecord): string | undefined =>
  getRuntime(rec.runtime)?.label;

export const cannotResumeWords = (name?: string): string =>
  `${START}${name ?? "its runtime"} on this machine`;

export const isCannotResumeWords = (v: string | undefined): v is string =>
  !!v?.startsWith(START);

export const cannotResumeRuntime = (words: string): string => words.slice(START.length).replace(/ on this machine$/, "");
