type Entry = {
  methods: readonly ("GET" | "HEAD")[];
  path: string;
  cls: "readonly";
  why: string;
};

const read = (path: string, why: string): Entry => ({
  methods: ["GET", "HEAD"],
  path,
  cls: "readonly",
  why,
});

export const AGENT_STATE_ROUTES: Entry[] = [
  read(
    "/api/agents/screen",
    "issue 2583: the redacted screen of an agent stopped on a dialog, for a caller with terminal access; an agent gets its own projects' agents only. Reads only",
  ),
  read(
    "/api/agents/stale",
    "D44: the running agents whose MCP servers are out of date (ids and projects)",
  ),
  read(
    "/api/agents/restart-status",
    "issue 1407: each agent of a restart for its tools, live (state, job command redacted, why one failed, redacted); a signed-in person's only",
  ),
];
