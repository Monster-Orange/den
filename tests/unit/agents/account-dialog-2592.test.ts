import { describe, expect, it } from "@jest/globals";
import {
  accountAsk,
  accountDialogOnScreen,
  accountKey,
  accountPlan,
  pairKey,
  type AccountChooser,
} from "../../../src/shared/agents/account-dialog.js";
import { ACCOUNT_CHOOSER } from "../../../src/shared/agents/account-chooser.js";

const NOTICE =
  "This session belongs to another account, so nothing was sent. Send a message to choose which account to use.";
const OPTIONS =
  "This session belongs to another account. Send a message to see your options.";
const held = (agent: string, from = "a-1", to = "a-2") => ({
  agent,
  from,
  to,
});

describe("issue 2592: the account dialog", () => {
  it.each([NOTICE, OPTIONS])("is seen on screen, even wrapped", (line) => {
    const wrapped = line.replace(/ /g, (s, i) => (i % 40 < 6 ? "\r\n  " : s));
    expect(accountDialogOnScreen(`\x1b[2J> hi\r\n${wrapped}\r\n> `)).toBe(true);
  });

  it.each([
    "Select login method:\n > 1. Claude account with subscription",
    "You've hit your monthly spend limit.\n > 1. Add funds",
    "Do you want to proceed?\n > 1. Yes\n   2. No",
  ])("is not a sign-in, payment or permission dialog", (screen) => {
    expect(accountDialogOnScreen(screen)).toBe(false);
  });

  it("an allowed pair is answered with no ask", () => {
    const plan = accountPlan(
      [held("x")],
      {
        allowed: [pairKey("a-1", "a-2")],
        declined: [],
      },
      true,
    );
    expect(plan.byHand).toEqual([]);
    expect(plan.answer).toEqual(["x"]);
    expect(plan.ask).toEqual([]);
  });

  it("an undecided pair is one ask for every waiting agent", () => {
    const plan = accountPlan(
      [held("x"), held("y")],
      {
        allowed: [],
        declined: [],
      },
      true,
    );
    expect(plan.answer).toEqual([]);
    expect(plan.ask).toEqual([accountAsk("a-1", "a-2", ["x", "y"])]);
  });

  it("a pair is one way, and a declined pair is left alone", () => {
    const plan = accountPlan(
      [held("x", "a-2", "a-1"), held("y")],
      {
        allowed: [pairKey("a-1", "a-2")],
        declined: [pairKey("a-2", "a-1")],
      },
      true,
    );
    expect(plan.answer).toEqual(["y"]);
    expect(plan.ask).toEqual([]);
  });

  it("an agent whose first account is unknown is never answered", () => {
    const plan = accountPlan(
      [held("x", "")],
      {
        allowed: [pairKey("", "a-2")],
        declined: [],
      },
      true,
    );
    expect(plan.answer).toEqual([]);
    expect(plan.ask).toEqual([]);
    expect(plan.byHand).toEqual([accountAsk("", "a-2", ["x"])]);
  });

  const fake: AccountChooser = {
    match: /FAKE account chooser/,
    cursor: ">",
    yes: /FAKE continue/,
    down: "\x1b[B",
    accept: "\r",
  };
  const screen = (first: string, second: string) =>
    `\x1b[2JFAKE account chooser\r\n> ${first}\r\n  ${second}\r\n`;

  it("presses enter only on the continue option of the chooser", () => {
    expect(accountKey(screen("FAKE continue", "FAKE stop"), fake)).toBe(
      "enter",
    );
    expect(accountKey(screen("FAKE stop", "FAKE continue"), fake)).toBe("down");
    expect(accountKey("Select login method:\n> 1. Claude", fake)).toBeNull();
  });

  it("ships with no chooser: no key, and the person is asked", () => {
    expect(ACCOUNT_CHOOSER).toBeNull();
    expect(
      accountKey(screen("FAKE continue", "x"), ACCOUNT_CHOOSER),
    ).toBeNull();
    const plan = accountPlan(
      [held("x"), held("y")],
      { allowed: [pairKey("a-1", "a-2")], declined: [] },
      ACCOUNT_CHOOSER !== null,
    );
    expect(plan.answer).toEqual([]);
    expect(plan.ask).toEqual([]);
    expect(plan.byHand).toEqual([accountAsk("a-1", "a-2", ["x", "y"])]);
  });
});
