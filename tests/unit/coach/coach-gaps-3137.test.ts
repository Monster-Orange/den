import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, describe, expect, it } from "@jest/globals";
import { buildCoachPage } from "../../../src/coach/page.js";
import { COACH_DEFAULTS } from "../../../src/coach/settings.js";
import { narrowBell } from "../../../src/notifications/notification-routes.js";
import {
  bellPrefs,
  bellView,
  COACH_NOTE_SUBJECT,
  NotificationStore,
} from "../../../src/notifications/notifications.js";

const tmp: string[] = [];
afterEach(() => {
  for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const noteStore = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-3137-gaps-"));
  tmp.push(dir);
  const store = new NotificationStore(dir);
  store.add({
    kind: "finished",
    subject: COACH_NOTE_SUBJECT,
    scope: "all",
    text: "coach",
  });
  return store;
};

describe("issue 3137: who gets the Coach's note, and where", () => {
  const bell = {
    unread: 0,
    coach: [{ read: false }],
    waiting: [],
    groups: [],
    updates: { count: 0, unread: 0, groups: [] },
    older: { count: 0, groups: [] },
    mutes: [],
  };
  const deps = { agentProjects: () => new Map<string, string>() };

  it("an agent limited to its own project doesn't get it", () => {
    expect(narrowBell(bell, (ws) => ws === "shop", deps).coach).toEqual([]);
  });

  it("one that may see Den gets it", () => {
    expect(narrowBell(bell, (ws) => ws === "den", deps).coach).toHaveLength(1);
  });

  it("is not counted under Updates", () => {
    const v = bellView(noteStore().list(), bellPrefs(null));
    expect(v.coach).toHaveLength(1);
    expect(v.updates).toEqual([]);
  });
});

describe("issue 3137: a failed run with no agent named", () => {
  it("names no agent on the page", () => {
    const page = buildCoachPage({
      report: null,
      settings: { ...COACH_DEFAULTS, enabled: true },
      run: {
        running: false,
        progress: null,
        failed: { at: "2026-12-18T14:00:00Z", error: "boom" },
      },
      open: [],
      improved: {},
      seen: [],
      nextAt: null,
    });
    expect(page.run.failed?.agentId).toBe("");
  });
});
