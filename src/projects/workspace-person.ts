import { isAgentTokenEnv } from "../sign-in/actor-token.js";
import {
  throughServer,
  type PersonServer,
} from "../sign-in/person-server-cli.js";

export type WorkspaceVerb = "create" | "activate" | "deactivate" | "delete";

export interface DeleteChoice {
  deleteFiles?: boolean;
  deleteUnpushed?: boolean;
}

export type WorkspaceAnswer =
  | { kind: "done"; json: Record<string, unknown> }
  | {
      kind: "refused";
      error: string;
      code?: string;
      unpushed?: Record<string, unknown[]>;
    }
  | { kind: "unanswered" };

export function workspacePersonRefusal(
  verb: WorkspaceVerb,
  env: Record<string, string | undefined> = process.env,
): string | null {
  return isAgentTokenEnv(env)
    ? `Only a person can ${verb} a project (this is an agent; it asks for a new project with a held write)`
    : null;
}

export async function workspaceViaServer(
  verb: WorkspaceVerb,
  name: string,
  server: PersonServer,
  choice: DeleteChoice = {},
): Promise<WorkspaceAnswer> {
  const call =
    verb === "create"
      ? (["POST", "/api/workspaces/create", { name }] as const)
      : verb === "delete"
        ? ([
            "DELETE",
            "/api/workspaces",
            {
              name,
              ...(choice.deleteFiles ? { cleanupDirectory: true } : {}),
              ...(choice.deleteUnpushed ? { deleteUnpushed: true } : {}),
            },
          ] as const)
        : (["POST", "/api/workspaces", { name, action: verb }] as const);
  try {
    const json = await throughServer(server, call[0], call[1], call[2]);
    return json === null ? { kind: "unanswered" } : { kind: "done", json };
  } catch (e) {
    const err = e as Error & {
      code?: string;
      body?: { unpushed?: Record<string, unknown[]> };
    };
    return {
      kind: "refused",
      error: err.message,
      ...(err.code ? { code: err.code } : {}),
      ...(err.body?.unpushed ? { unpushed: err.body.unpushed } : {}),
    };
  }
}

export function seedResetRefusal(
  o: { reset: boolean; willReset: boolean; via: string },
  env: Record<string, string | undefined> = process.env,
): string | null {
  if (!isAgentTokenEnv(env) || (!o.reset && !o.willReset)) return null;
  return `Only a person can reset projects (\`${o.via}\` with a reset); this is an agent, so nothing was changed`;
}

export async function seedResetViaServer(
  server: PersonServer,
): Promise<
  | { kind: "done"; seeded: { name: string; repos: string[] }[] }
  | { kind: "refused"; error: string }
  | { kind: "unanswered" }
> {
  try {
    const json = await throughServer(server, "POST", "/api/workspaces/seed", {
      reset: true,
    });
    if (json === null) return { kind: "unanswered" };
    const seeded = Array.isArray(json.seeded)
      ? (json.seeded as { name: string; repos: string[] }[])
      : [];
    return { kind: "done", seeded };
  } catch (e) {
    return { kind: "refused", error: (e as Error).message };
  }
}
