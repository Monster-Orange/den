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

  it("shows the lines to remove and to change as code", async () => {
    const { undoRefusedNote } =
      await import("../../../src/coach/ui/coach-improve.js");
    const note = (undoLeft: unknown) =>
      undoRefusedNote({
        id: "denials:a",
        persona: "be-dev",
        workspace: "shop",
        applied: { undoRefused: "cant_rebuild", undoLeft },
      });
    const both = note({ remove: ["<x-a>"], change: ["x-model"] });
    expect(both).toContain('data-lines="remove"><code>&lt;x-a&gt;</code>');
    expect(both).toContain('data-lines="change"><code>x-model</code>');
    expect(both).not.toContain("co.ap.changeBack");
    const none = note({ remove: [], change: [] });
    expect(none).not.toContain("data-lines");
    expect(none).toContain("co.ap.changeBack");
  });
});
