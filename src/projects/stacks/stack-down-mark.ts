import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../../shared/atomic-write.js";

const file = (stackDir: string) => path.join(stackDir, "down");

export function markStackDown(stackDir: string): void {
  fs.mkdirSync(stackDir, { recursive: true });
  writeFileAtomic(file(stackDir), "");
}

export function markStackUp(stackDir: string): void {
  fs.rmSync(file(stackDir), { force: true });
}

export function stackMarkedDown(stackDir: string): boolean {
  return fs.existsSync(file(stackDir));
}
