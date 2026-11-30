
import { describe, expect, it, jest } from "@jest/globals";
import { teardownLedger } from "../../../src/gate/pillars/journeys/teardown.js";
import type { TeardownHttpClient } from "../../../src/gate/pillars/journeys/teardown.js";
import { RunLedger } from "../../../src/gate/pillars/journeys/tools/ledger.js";
import { testLedgerRegistry } from "./fixtures/test-app.js";

function seededLedger(): RunLedger {
  const ledger = new RunLedger(testLedgerRegistry());
  ledger.record(
    {
      method: "POST",
      pathOrUrl: "/api/v1/items",
      status: 201,
      body: { id: "item-1" },
    },
    "http-tool",
  );
  ledger.record(
    {
      method: "POST",
      pathOrUrl: "http://localhost:8000/api/v1/folders",
      status: 200,
      body: { id: "fold-1" },
    },
    "browser",
  );
  ledger.record(
    {
      method: "POST",
      pathOrUrl: "/api/v1/widgets",
      status: 201,
      body: { id: "widget-1" },
    },
    "browser",
  );
  return ledger;
}

describe("teardownLedger", () => {
  it("deletes recognized resources from BOTH feeds in reverse creation order", async () => {
    const calls: Array<{ method: string; path: string }> = [];
    const client: TeardownHttpClient = async (request) => {
      calls.push(request);
      return { status: 204 };
    };

    const report = await teardownLedger(seededLedger(), client);

    expect(calls).toEqual([
      { method: "DELETE", path: "/api/v1/folders/fold-1" },
      { method: "DELETE", path: "/api/v1/items/item-1" },
    ]);
    expect(report.results).toHaveLength(2);
    expect(report.results.every((result) => result.ok)).toBe(true);
    expect(report.failures).toEqual([]);
  });

  it("uses each entry's explicit cleanup descriptor — no guessed paths", async () => {
    const client = jest.fn(async () => ({ status: 200 }));

    await teardownLedger(seededLedger(), client as TeardownHttpClient);

    expect(client).toHaveBeenCalledTimes(2);
    const paths = (client.mock.calls as Array<[{ path: string }]>).map(
      ([request]) => request.path,
    );
    expect(paths).not.toContainEqual(expect.stringContaining("widget"));
  });

  it("surfaces non-2xx deletions as failures — never swallowed", async () => {
    const client: TeardownHttpClient = async (request) =>
      request.path.includes("fold-1") ? { status: 500 } : { status: 204 };

    const report = await teardownLedger(seededLedger(), client);

    expect(report.failures).toHaveLength(1);
    expect(report.failures[0].entry.id).toBe("fold-1");
    expect(report.failures[0].status).toBe(500);
    expect(report.failures[0].ok).toBe(false);
  });

  it("surfaces thrown client errors as failures and continues with remaining entries", async () => {
    const calls: string[] = [];
    const client: TeardownHttpClient = async (request) => {
      calls.push(request.path);
      if (request.path.includes("fold-1")) {
        throw new Error("network down");
      }
      return { status: 204 };
    };

    const report = await teardownLedger(seededLedger(), client);

    expect(calls).toEqual(["/api/v1/folders/fold-1", "/api/v1/items/item-1"]);
    expect(report.failures).toHaveLength(1);
    expect(report.failures[0].error).toMatch(/network down/);
  });

  it("passes unmanaged-mutation warnings through into the report", async () => {
    const client: TeardownHttpClient = async () => ({ status: 204 });

    const report = await teardownLedger(seededLedger(), client);

    expect(report.unmanagedWarnings).toHaveLength(1);
    expect(report.unmanagedWarnings[0]).toMatchObject({
      method: "POST",
      path: "/api/v1/widgets",
      source: "browser",
    });
  });

  it("passes ledger interception errors through into the report (review finding 7)", async () => {
    const client: TeardownHttpClient = async () => ({ status: 204 });
    const ledger = seededLedger();
    ledger.recordInterceptionError("response handler exploded");

    const report = await teardownLedger(ledger, client);

    expect(report.interceptionErrors).toEqual(["response handler exploded"]);
  });

  it("handles an empty ledger without any client calls", async () => {
    const client = jest.fn(async () => ({ status: 204 }));

    const report = await teardownLedger(
      new RunLedger(testLedgerRegistry()),
      client as TeardownHttpClient,
    );

    expect(client).not.toHaveBeenCalled();
    expect(report.results).toEqual([]);
    expect(report.failures).toEqual([]);
    expect(report.unmanagedWarnings).toEqual([]);
  });
});
