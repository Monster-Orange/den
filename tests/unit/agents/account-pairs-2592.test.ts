import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  choiceRows,
  patchPairChoices,
  seeLogins,
  seenPairs,
} from "../../../src/agents/account-pairs.js";

const ONE = "a".repeat(16);
const TWO = "b".repeat(16);
const PAIR = `${ONE}>${TWO}`;
let dir = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-pairs-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("issue 2592: the login pairs Den has seen", () => {
  it("numbers logins in the order first seen and keeps the file private", () => {
    seeLogins(dir, ONE, TWO);
    seeLogins(dir, TWO, ONE);
    seeLogins(dir, ONE, TWO);
    expect(seenPairs(dir).map((p) => [p.from, p.to])).toEqual([
      [1, 2],
      [2, 1],
    ]);
    const file = path.join(dir, "account-logins.json");
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  });

  it("a missing or unreadable file means nothing is seen, so nothing is allowed", () => {
    expect(seenPairs(dir)).toEqual([]);
    fs.writeFileSync(path.join(dir, "account-logins.json"), "{nope");
    expect(seenPairs(dir)).toEqual([]);
    expect(choiceRows(dir, {})).toEqual([]);
  });

  it("allow, ask and deny move the pair between the two lists", () => {
    seeLogins(dir, ONE, TWO);
    const user: { agents?: Record<string, unknown> } = {};
    const set = (choice: string) =>
      patchPairChoices(user, dir, [{ from: 1, to: 2, choice }]);
    expect(set("allow")).toEqual({ ok: true, changed: true });
    expect(user.agents).toEqual({ account_pairs: [PAIR] });
    expect(set("deny").ok).toBe(true);
    expect(user.agents).toEqual({ account_pairs_declined: [PAIR] });
    expect(set("ask").ok).toBe(true);
    expect(user.agents).toBeUndefined();
    expect(set("yes").ok).toBe(false);
  });
});
