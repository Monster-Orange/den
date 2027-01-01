type Entry = {
  methods: readonly ("GET" | "HEAD" | "POST" | "DELETE")[];
  path: string;
  cls: "readonly" | "mutating";
  why: string;
};

const M = (methods: Entry["methods"], path: string, why: string): Entry => ({
  methods,
  path,
  cls: "mutating",
  why,
});
const R = (path: string, why: string): Entry => ({
  methods: ["GET", "HEAD"],
  path,
  cls: "readonly",
  why,
});

export const PERSONA_ROUTES: readonly Entry[] = [
  R("/api/personas/:id", "one persona with its instructions (AG-10.6 Details)"),
  M(
    ["POST"],
    "/api/personas",
    "New persona: a person's own, in the state dir (AG-10.7); never an agent's token",
  ),
  M(
    ["POST", "DELETE"],
    "/api/personas/:id",
    "edits or deletes a person's own persona (AG-10.7); never an agent's token",
  ),
  M(
    ["POST"],
    "/api/personas/:id/copy-to-hub",
    "issue 2344: a person copies one of Den's own personas to Hub, private; never an agent's token",
  ),
  R("/api/hub/personas", "issue 2344: Hub's state for the Personas pane"),
  R(
    "/api/hub/personas/copy-all",
    "issue 2474: what Copy all to Hub would do with each persona; writes nothing",
  ),
  R(
    "/api/hub/skills/offered",
    "issue 2763: the skills Hub offers an agent, for the Start agent form; never an agent's token",
  ),
  R(
    "/api/hub/skills/waiting",
    "issue 2788: the skill versions that wait for the person; never an agent's token",
  ),
  M(
    ["POST"],
    "/api/hub/personas/copy-all/run",
    "issue 2474: a person copies the list they saw to Hub from the Personas page; never an agent's token",
  ),
  M(
    ["POST"],
    "/api/hub/personas/read",
    "issue 2344: reads Hub's personas again now",
  ),
];
