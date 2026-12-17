import * as fs from "fs";
import * as path from "path";

export const ADOPTED_FILE = "den-edge-adopted.json";

export interface AdoptedMark {
  damaged: boolean;
  importedInto?: string;
}

export class EdgeAdoptedError extends Error {
  constructor(readonly code = "edge_adopted.stopped") {
    super(
      "This edge now belongs to the shared edge, so Den changes nothing in it. " +
        "Undo the takeover in the shared edge to give it back to Den.",
    );
  }
}

export function adoptedMark(stateDir: string): AdoptedMark | null {
  let text: string;
  try {
    text = fs.readFileSync(path.join(stateDir, ADOPTED_FILE), "utf8");
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT"
      ? null
      : { damaged: true };
  }
  try {
    const v = JSON.parse(text) as { importedInto?: unknown } | null;
    if (!v || typeof v !== "object") return { damaged: true };
    return typeof v.importedInto === "string"
      ? { damaged: false, importedInto: v.importedInto }
      : { damaged: false };
  } catch {
    return { damaged: true };
  }
}

export function assertNotAdopted(
  stateDir: string,
  opts: { allowImported?: boolean } = {},
): void {
  const mark = adoptedMark(stateDir);
  if (!mark) return;
  if (opts.allowImported && mark.importedInto) return;
  throw new EdgeAdoptedError();
}
