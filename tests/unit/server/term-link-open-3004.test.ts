import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import {
  linkOpen,
  webLinkWait,
} from "../../../src/ui/server/public/term-input.js";

const PLAIN = "https://example.test/plain";
const OSC = "https://example.test/osc-8";

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

describe("issue 3004: a terminal link opens in the click itself, never from a timer", () => {
  for (const [kind, url] of [
    ["a plain URL", PLAIN],
    ["an OSC 8 link", OSC],
  ] as const) {
    it(`${kind}: nothing opens until the click, however long it waits`, () => {
      const open = jest.fn();
      const w = webLinkWait(open);
      w.arm(url);
      jest.advanceTimersByTime(60_000);
      expect(open).not.toHaveBeenCalled();
    });

    it(`${kind}: the click opens it before the click handler returns, once`, () => {
      const open = jest.fn();
      const w = webLinkWait(open);
      w.arm(url);
      w.click();
      expect(open).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledWith(url);
      w.click();
      jest.advanceTimersByTime(60_000);
      expect(open).toHaveBeenCalledTimes(1);
    });
  }

  it("a later link replaces an earlier one that no click took", () => {
    const open = jest.fn();
    const w = webLinkWait(open);
    w.arm(PLAIN);
    w.arm(OSC);
    w.click();
    expect(open.mock.calls).toEqual([[OSC]]);
  });

  it("a new press drops a link no click took: a plain click opens nothing", () => {
    const open = jest.fn();
    const w = webLinkWait(open);
    w.arm(PLAIN);
    w.drop();
    w.click();
    expect(open).not.toHaveBeenCalled();
  });

  it("a click with nothing armed opens nothing", () => {
    const open = jest.fn();
    webLinkWait(open).click();
    expect(open).not.toHaveBeenCalled();
  });

  it("only http and https arm", () => {
    const open = jest.fn();
    const w = webLinkWait(open);
    for (const u of ["javascript:alert(1)", "file:///etc/passwd", ""]) {
      w.arm(u);
      w.click();
    }
    expect(open).not.toHaveBeenCalled();
  });

  it("the tab is a real link click with noopener, so window.opener is null", () => {
    const made: Record<string, unknown>[] = [];
    const doc = {
      body: { appendChild: jest.fn() },
      createElement: () => {
        const a: Record<string, unknown> = {
          click: () => made.push({ ...a }),
          remove: () => undefined,
        };
        return a;
      },
    } as unknown as Document;
    linkOpen(PLAIN, doc);
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({
      href: PLAIN,
      target: "_blank",
      rel: "noopener noreferrer",
    });
  });
});
