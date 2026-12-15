type Entry = {
  methods: readonly "POST"[];
  path: string;
  cls: "mutating";
  why: string;
};

const M = (methods: Entry["methods"], path: string, why: string): Entry => ({
  methods,
  path,
  cls: "mutating",
  why,
});

export const NOTIFICATION_WRITE_ROUTES: readonly Entry[] = [
  M(
    ["POST"],
    "/api/notifications/post",
    "Issue 2493: the person's scripts post one bell entry; known titles, https links",
  ),
  M(
    ["POST"],
    "/api/agents/self/bell-post",
    "Issue 2493: an agent (its own token only) posts one bell entry to its person; rate limited",
  ),
  M(["POST"], "/api/notifications/read", "NT-3: mark notifications read"),
  M(["POST"], "/api/notifications/clear", "NT-3: clear the read ones"),
  M(
    ["POST"],
    "/api/notifications/mute",
    "NT-3: mute an agent or a project for a time",
  ),
  M(
    ["POST"],
    "/api/notifications/withdraw",
    "Issue 1008: withdraw a question settled elsewhere (the agent that asked, or the person); audited",
  ),
  M(
    ["POST"],
    "/api/notifications/looking",
    "NT-2: a page shows these agents now, so they don't notify",
  ),
];
