import { describe, expect, it } from "@jest/globals";
import { sharedInstructions } from "../../../src/shared/agents/guardrails.js";
import {
  loadPersonas,
  rolePrompt,
  serverPersona,
  type Persona,
} from "../../../src/shared/agents/personas.js";
import { CAME_WITH_DEN_SOURCE } from "../../../src/shared/agents/came-with-den.js";

const SECTION = /^### Run and QA locally$/m;
const TOOLS = [
  "stacks",
  "services",
  "service_try",
  "edge_status",
  "logs_search",
  "logs_tail",
];
const QA_URL = /https:\/\/<route>\.<stack>\.<edge domain>/;

function section(text: string): string {
  const at = text.search(SECTION);
  expect(at).toBeGreaterThan(-1);
  const rest = text.slice(text.indexOf("\n", at) + 1);
  const next = rest.search(/^#{2,3} /m);
  return next < 0 ? rest : rest.slice(0, next);
}

function carriesTheRule(text: string) {
  for (const t of ["service_try", "edge_status"])
    expect([t, text.includes(`\`${t}\``)]).toEqual([t, true]);
  expect(text).toMatch(QA_URL);
  expect(text).toMatch(/loopback/);
  expect(text).toMatch(/docker/);
  expect(text).toMatch(/traefik/);
  expect(text).toMatch(/`report`/);
}

const bare = (over: Partial<Persona> = {}): Persona => ({
  id: "planner",
  role: "Writes stories.",
  description: "Writes stories.",
  category: "planning",
  allowedCommands: [],
  origin: "distribution",
  prompt: "You plan the work.",
  standing: true,
  tools: [],
  context: [],
  source: "/pack/planner.md",
  guardrails: { hooks: false, instructions: false },
  ...over,
});

describe("issue 2171: every agent knows how to run and QA a stack with Den's tools", () => {
  it.each([
    ["with a hand-back", {}],
    ["without a hand-back", { handback: false }],
  ])("the shared instructions have the section, %s", (_label, opts) => {
    const s = section(sharedInstructions(undefined, opts));
    for (const t of TOOLS)
      expect([t, s.includes(`\`${t}\``)]).toEqual([t, true]);
    carriesTheRule(s);
    expect(s).toMatch(/compose/);
  });

  it("every built-in persona's role prompt carries the section", () => {
    const all = [...loadPersonas([], CAME_WITH_DEN_SOURCE).values()];
    expect(all.length).toBeGreaterThan(3);
    for (const p of all) {
      const text = rolePrompt(p, "a1", "north", "acme");
      expect([p.id, SECTION.test(text)]).toEqual([p.id, true]);
      carriesTheRule(section(text));
    }
  });

  it("a persona without the shared instructions still gets the rule", () => {
    const text = rolePrompt(bare(), "a1", "north", "acme");
    expect(text).not.toMatch(SECTION);
    carriesTheRule(text);
  });

  it("the server agent gets the rule too", () => {
    carriesTheRule(rolePrompt(serverPersona(), "server", "den-server", "acme"));
  });
});
