import { describe, expect, it } from "@jest/globals";
import { ownerNameFromGithub } from "../../../src/github/owner-github.js";

const API = "http://127.0.0.1:1";
const owner = { id: 4242, login: "octo-lead", owner: "github:4242" };

function refused(code: string, message = `connect ${code} 127.0.0.1:1`) {
  return new TypeError("fetch failed", {
    cause: Object.assign(new Error(message), {
      code,
      headers: { authorization: "Bearer SECRET-TOKEN" },
    }),
  });
}

function script(steps: Array<Error | Response>) {
  const calls: string[] = [];
  const f = (async (url: string) => {
    calls.push(url);
    const s = steps[Math.min(calls.length - 1, steps.length - 1)];
    if (s instanceof Error) throw s;
    return s;
  }) as unknown as typeof fetch;
  return { f, calls };
}

const profile = () =>
  new Response(JSON.stringify({ id: 4242, login: "octo-lead", name: "O L" }), {
    status: 200,
  });

async function run(
  steps: Array<Error | Response>,
  over: Record<string, unknown> = {},
) {
  const said: string[] = [];
  const kept: string[] = [];
  const { f, calls } = script(steps);
  const name = await ownerNameFromGithub({
    api: API,
    fake: true,
    readOwner: () => owner as never,
    setOwnerName: (_l: string, n: string) => void kept.push(n),
    onSkip: (w: string) => void said.push(w),
    retryDelayMs: 0,
    fetch: f,
    ...over,
  } as never);
  return { name, said, kept, calls };
}

describe("issue 1555: a failed owner-name fetch says its cause, and a refused connection is tried once more", () => {
  it("the skip line carries the cause's code and message", async () => {
    const r = await run([refused("ECONNREFUSED"), refused("ECONNREFUSED")]);
    expect(r.name).toBeNull();
    expect(r.said).toHaveLength(1);
    expect(r.said[0]).toContain("ECONNREFUSED");
    expect(r.said[0]).toContain("connect ECONNREFUSED 127.0.0.1:1");
  });

  it("never writes headers, tokens or request options from the cause", async () => {
    const r = await run([refused("ECONNREFUSED"), refused("ECONNREFUSED")]);
    expect(r.said.join("\n")).not.toContain("SECRET-TOKEN");
    expect(r.said.join("\n")).not.toContain("authorization");
  });

  it("a refused connection is tried once more, and the second try keeps the name", async () => {
    const r = await run([refused("ECONNREFUSED"), profile()]);
    expect(r.calls).toHaveLength(2);
    expect(r.name).toBe("O L");
    expect(r.kept).toEqual(["O L"]);
    expect(r.said).toEqual([]);
  });

  it("two refusals in a row stop at two calls", async () => {
    const r = await run([refused("ECONNREFUSED")]);
    expect(r.calls).toHaveLength(2);
  });

  it.each(["ECONNRESET", "EAI_AGAIN"])(
    "%s is tried once more too",
    async (c) => {
      const r = await run([refused(c), profile()]);
      expect(r.calls).toHaveLength(2);
      expect(r.name).toBe("O L");
    },
  );

  it("another cause code is not retried, and still says its code", async () => {
    const r = await run([
      refused("CERT_HAS_EXPIRED", "certificate has expired"),
    ]);
    expect(r.calls).toHaveLength(1);
    expect(r.said[0]).toContain("CERT_HAS_EXPIRED");
  });

  it("an error with no cause says what it said before, and is not retried", async () => {
    const r = await run([new Error("offline")]);
    expect(r.calls).toHaveLength(1);
    expect(r.said).toEqual(["GitHub didn't answer: offline"]);
  });

  it("a timeout is not retried", async () => {
    const r = await run([new DOMException("timed out", "TimeoutError")]);
    expect(r.calls).toHaveLength(1);
  });

  it("an answer that is not ok is not retried", async () => {
    const r = await run([new Response("{}", { status: 503 })]);
    expect(r.calls).toHaveLength(1);
    expect(r.said).toEqual(["GitHub answered 503"]);
  });
});
