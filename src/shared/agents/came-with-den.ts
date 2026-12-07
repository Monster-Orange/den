import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../atomic-write.js";
import { enginePath } from "../engine.js";

export const CAME_WITH_DEN_SOURCE = enginePath(
  "src",
  "shared",
  "agents",
  "came-with-den",
);

export const cameWithDenDir = (stateDir: string) =>
  path.join(stateDir, "came-with-den");

const doneFile = (stateDir: string) =>
  path.join(stateDir, "came-with-den.json");

const USED_BEFORE = ["web.secret", "agents", "agent-files", "personas"];

function addOnce(file: string, content: string): void {
  if (!fs.existsSync(file))
    writeFileAtomic(file, content, { mode: 0o600, exclusive: true });
}

export function settleCameWithDen(stateDir: string): void {
  try {
    if (fs.existsSync(doneFile(stateDir))) return;
    const used = USED_BEFORE.some((f) =>
      fs.existsSync(path.join(stateDir, f)),
    );
    if (used) {
      fs.mkdirSync(cameWithDenDir(stateDir), { recursive: true, mode: 0o700 });
      for (const name of fs.readdirSync(CAME_WITH_DEN_SOURCE))
        addOnce(
          path.join(cameWithDenDir(stateDir), name),
          fs.readFileSync(path.join(CAME_WITH_DEN_SOURCE, name), "utf-8"),
        );
    }
    fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    addOnce(doneFile(stateDir), `${JSON.stringify({ copied: used })}\n`);
  } catch (e) {
    process.stderr.write(
      `came-with-den: not settled, will try again: ${(e as Error).message}\n`,
    );
  }
}
