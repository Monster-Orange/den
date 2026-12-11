import { type DenTool } from "./tool-context.js";
import {
  HELD,
  noteArg,
  askArg,
  needArg,
  askPerson,
  personaShape,
  personaArgs,
} from "./approval-ask.js";

export const PERSONA_TOOLS: DenTool[] = [
  {
    name: "persona_create",
    title: "Add a persona",
    description:
      "Add a persona (a reusable role an agent starts from), as the Personas page's New persona does. The person's Allow shows every field and the instructions in full. personas lists the roles, categories and runtimes it may name. It gets an id from its name. A project's agent adds it to its project: a file in the project's repo (.den/personas) for the person to commit; Den's own agent adds this machine's own, or a project's when it names `project`." +
      HELD,
    action: true,
    shape: personaShape(false),
    async run(a, ctx) {
      return askPerson(
        "persona_create",
        "persona_create",
        personaArgs(a),
        a,
        ctx,
      );
    },
  },
  {
    name: "persona_update",
    title: "Change a persona",
    description:
      "Change a persona (`id`), giving only the fields that change. A project's agent changes its project's personas (its repos' .den/personas files); Den's own agent changes this machine's own, or a project's when it names `project`. A built-in persona, or one the distribution ships, can't change: add a copy with persona_create." +
      HELD,
    action: true,
    shape: personaShape(true),
    async run(a, ctx) {
      const id = needArg("persona_update", a, "id", "the persona's id");
      return askPerson(
        "persona_update",
        "persona_update",
        { id, ...personaArgs(a) },
        a,
        ctx,
      );
    },
  },
  {
    name: "persona_copy_all",
    title: "Copy all personas to Hub",
    description:
      "Copy every persona of this Den that isn't in the linked Hub yet, as one request. The answer's params.plan gives each persona's id with its action code: copy, a skip when Hub has it already, or rename (a different persona has the name, so it gets \"(from <Den>)\"); nothing in Hub is overwritten. Only the person's own Allow runs it." +
      HELD,
    action: true,
    shape: { note: noteArg, ask: askArg },
    async run(a, ctx) {
      return askPerson("persona_copy_all", "persona_copy_all", {}, a, ctx);
    },
  },
];
