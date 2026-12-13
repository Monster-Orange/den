import * as fs from "fs";
import * as path from "path";

const TESTER = `---
name: tester
description: waits for what a live check asks
---
Wait for what you are asked to do.
`;

export function addTester(den2) {
  const home = den2?.o?.denHome;
  if (!home) throw new Error("the throwaway Den names no state folder");
  const dir = path.join(home, "personas");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(dir, "tester.md"), TESTER, { mode: 0o600 });
}
