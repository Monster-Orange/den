import * as os from "os";
import * as path from "path";
import { askDir } from "../../../src/shared/den-ask/store";

describe("a test run keeps its asks away from this machine's inbox (2978)", () => {
  it("resolves the ask folder under the temp folder, for this process and its children", () => {
    const rel = path.relative(os.tmpdir(), askDir({ ...process.env }));
    expect(rel.startsWith("..") || path.isAbsolute(rel)).toBe(false);
  });
});
