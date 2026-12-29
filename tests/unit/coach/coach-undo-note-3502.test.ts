import { describe, expect, it } from "@jest/globals";

describe("issue 3502: the note under a refused Undo", () => {
  it("names which refusal it is, and links the persona", async () => {
    const { undoRefusedNote } =
      await import("../../../src/coach/ui/coach-improve.js");
    const note = (undoRefused: string) =>
      undoRefusedNote({
        id: "denials:a",
        persona: "be-dev",
        workspace: "shop",
        applied: { undoRefused },
      });
    for (const code of ["changed_since", "cant_rebuild"]) {
      expect(note(code)).toContain(`data-code="${code}"`);
      expect(note(code)).toContain("persona=be-dev&amp;personaIn=shop");
    }
    expect(note("cant_rebuild")).toContain("co.ap.undoLost");
    expect(note("changed_since")).toContain("co.ap.undoRefused");
  });
});
