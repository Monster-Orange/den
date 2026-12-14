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
  M(
    ["POST"],
    "/api/personas/:id/hub-override",
    "issue 2437: a person overrides a Hub persona's mode and commands locally; never an agent's token",
  ),
  R("/api/hub/personas", "issue 2344: Hub's state for the Personas pane"),
  M(
    ["POST"],
    "/api/hub/personas/read",
    "issue 2344: reads Hub's personas again now",
  ),
];
