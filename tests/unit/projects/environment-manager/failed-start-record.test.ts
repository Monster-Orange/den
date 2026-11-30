import { failedStartCleanup } from "../../../../src/projects/environment-manager/service-runner";

const rec = { pgid: 4242, startedAt: "Sat Nov  7 22:44:48 2026" };

describe("failedStartCleanup", () => {
  it("a non-zero exit whose recorded group is gone: no record", () => {
    expect(
      failedStartCleanup(3, rec, "gone", { pgid: 4242, containers: [] }),
    ).toBe("unregister");
  });

  it("a non-zero exit before its group could be recorded: no record", () => {
    expect(failedStartCleanup(3, null, null, { containers: [] })).toBe(
      "unregister",
    );
  });

  it("containers still run: only the group goes", () => {
    expect(failedStartCleanup(3, null, null, { containers: ["db"] })).toBe(
      "clear-group",
    );
    expect(
      failedStartCleanup(3, rec, "gone", { pgid: 4242, containers: ["db"] }),
    ).toBe("clear-group");
  });

  it("keeps the record: a zero exit, a live group, another run's group, or no record", () => {
    expect(
      failedStartCleanup(0, rec, "gone", { pgid: 4242, containers: [] }),
    ).toBe("keep");
    expect(
      failedStartCleanup(3, rec, "ours", { pgid: 4242, containers: [] }),
    ).toBe("keep");
    expect(
      failedStartCleanup(3, rec, "gone", { pgid: 999, containers: [] }),
    ).toBe("keep");
    expect(failedStartCleanup(3, null, null, { pgid: 999 })).toBe("keep");
    expect(failedStartCleanup(3, null, null, undefined)).toBe("keep");
  });
});
