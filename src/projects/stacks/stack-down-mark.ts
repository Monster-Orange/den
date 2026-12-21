import * as fs from "fs";
import * as path from "path";

const file = (stackDir: string) => path.join(stackDir, "down");

export function markStackDown(stackDir: string): void {
  fs.mkdirSync(stackDir, { recursive: true });
  fs.writeFileSync(file(stackDir), "");
}

export function markStackUp(stackDir: string): void {
  fs.rmSync(file(stackDir), { force: true });
}

export function stackMarkedDown(stackDir: string): boolean {
  return fs.existsSync(file(stackDir));
}
