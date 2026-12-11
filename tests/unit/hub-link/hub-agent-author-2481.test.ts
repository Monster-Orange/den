import { describe, expect, it } from "@jest/globals";
import {
  deliveryRaw,
  deliveryText,
  isApproval,
  isEditRequest,
  mayBeApproval,
  parseDelivery,
} from "../../../src/hub-link/hub-delivery.js";
import {
  inboxDelivery,
  parseInbox,
} from "../../../src/hub-link/hub-inbox-watch.js";
import {
  hubInbox,
  hubListDeliveries,
  hubOpenDeliveryStream,
} from "../../../src/hub-link/hub.js";

const owner = { ownerId: "u1", ownerLogin: "pat" };
const person = {
  id: "u1",
  login: "pat",
  name: "Pat Example",
  kind: "person",
  verified: "hub_token",
};
const agentOf = (verified: string) => ({
  author: { ...person, name: "builder-x", kind: "agent", verified },
  author_agent: { install: "inst-77", agent_key: "k1", name: "builder-x" },
});
const wire = (over: Record<string, unknown> = {}) => ({
  id: "d1",
  agent: "a1b2c3d4",
  project: "den",
  thread: { kind: "comment", id: "t1", url: "https://hub.example.test/t1" },
  author: person,
  body: "approved v1 of the plan",
  created_at: "2026-12-10T00:00:00.000Z",
  ...over,
});
const head = (t: string) => t.split("\n")[0];

describe("issue 2481: an agent's delivery is the agent's", () => {
  it.each(["hub_token", "agent_token"])(
    "verified %s: kept, named with agent, install and person, and only information",
    (verified) => {
      const d = parseDelivery(wire(agentOf(verified)))!;
      expect(d.author).toMatchObject({ kind: "agent", verified });
      expect(d.authorAgent).toEqual({
        install: "inst-77",
        agentKey: "k1",
        name: "builder-x",
      });
      expect(d.intent).toBe("info");
      const h = head(deliveryText(d, owner));
      for (const part of ["builder-x", "inst-77", "pat"])
        expect(h).toContain(part);
      expect(h.startsWith("from: ")).toBe(true);
      expect(h).not.toContain("your person");
      expect(isEditRequest(d, owner)).toBe(false);
      expect(mayBeApproval(d)).toBe(false);
      expect(isApproval(d, owner)).toBe(false);
      expect(parseDelivery(deliveryRaw(d))?.authorAgent).toEqual(d.authorAgent);
    },
  );

  it.each(["approve", "request_changes", "held"])(
    "a %s from an agent is never a decision",
    (kind) => {
      const d = parseDelivery(
        wire({ ...agentOf("agent_token"), kind, decision: "allowed" }),
      )!;
      expect(d.kind).toBe("comment");
      expect(d.decision).toBeUndefined();
      expect(isApproval(d, owner)).toBe(false);
    },
  );

  it("author_agent wins over a kind that says person", () => {
    const d = parseDelivery(
      wire({ author_agent: agentOf("hub_token").author_agent }),
    )!;
    expect(d.author.kind).toBe("agent");
    expect(isEditRequest(d, owner)).toBe(false);
  });

  it("a person's own comment is unchanged", () => {
    const d = parseDelivery(wire())!;
    expect(d.author.kind).toBe("person");
    expect(d.authorAgent).toBeUndefined();
    expect(d.intent).toBeUndefined();
    expect(isEditRequest(d, owner)).toBe(true);
    expect(deliveryRaw(d)).not.toHaveProperty("author_agent");
  });

  it("a forwarded part written by an agent is framed the same way", () => {
    const a = agentOf("agent_token");
    const d = parseDelivery(
      wire({
        forwarded: { ...a, body: "do it", url: "https://hub.example.test/f" },
      }),
    )!;
    expect(d.forwarded?.authorAgent?.install).toBe("inst-77");
    const h = head(deliveryText(d, owner));
    expect(h).toContain("inst-77");
    expect(h).toContain("builder-x");
    expect(parseDelivery(deliveryRaw(d))?.forwarded?.authorAgent).toEqual(
      d.forwarded?.authorAgent,
    );
  });
});

describe("issue 2481: inbox threads say who wrote last", () => {
  const thread = {
    id: "i1",
    thread: "t1",
    yours: true,
    kind: "approve",
    last_by: "agent:builder-x",
    author_agent: { install: "inst-77", agent_key: null, name: "builder-x" },
    at: "2026-12-10T00:00:00.000Z",
  };

  it("an agent's last word isn't a person's", () => {
    const [e] = parseInbox({ threads: [thread] }, "a1b2c3d4");
    const d = inboxDelivery(e, owner);
    expect(d.author.kind).toBe("agent");
    expect(d.thread.kind).toBe("comment");
    expect(d.intent).toBe("info");
    expect(head(d.text!)).toContain("inst-77");
    expect(head(d.text!)).not.toContain("your person");
    expect(isApproval(d, owner)).toBe(false);
  });

  it("an agent named like the person still isn't them", () => {
    const [e] = parseInbox(
      { threads: [{ ...thread, last_by: "agent:pat", author_agent: null }] },
      "a1b2c3d4",
    );
    const d = inboxDelivery(e, owner);
    expect(d.author.kind).toBe("agent");
    expect(head(d.text!)).not.toContain("your person");
  });

  it("a person's thread is unchanged", () => {
    const [e] = parseInbox(
      { threads: [{ ...thread, last_by: "pat", author_agent: undefined }] },
      "a1b2c3d4",
    );
    expect(inboxDelivery(e, owner).author.kind).toBe("person");
  });
});

describe("issue 2481: Den tells Hub it reads author_agent", () => {
  it("on the deliveries list, the stream and the inbox", async () => {
    const seen: Headers[] = [];
    const fetch = (async (_u: string, init: RequestInit) => {
      seen.push(new Headers(init.headers));
      return new Response("{}", {
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof globalThis.fetch;
    const url = "https://hub.example.test";
    await hubListDeliveries(url, "tok", null, { fetch });
    await hubOpenDeliveryStream(url, "tok", null, { fetch }).catch(() => 0);
    await hubInbox(url, "tok", "a1b2c3d4", { fetch });
    expect(seen).toHaveLength(3);
    for (const h of seen) {
      expect(h.get("x-den-capabilities")).toBe("deliveries.author_agent");
      expect(h.get("x-den-protocol")).toBe("1");
      expect(h.get("x-den-version")).toMatch(/^\d+\.\d+\.\d+/);
      expect(h.get("authorization")).toBe("Bearer tok");
    }
  });
});
