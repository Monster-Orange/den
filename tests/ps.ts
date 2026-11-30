import { execFileSync } from "child_process";
import { PS_MAX_BUFFER } from "../src/shared/process/ps-buffer.js";

export function psOut(args: string[]): string {
  return execFileSync("ps", args, {
    encoding: "utf-8",
    maxBuffer: PS_MAX_BUFFER,
  });
}
