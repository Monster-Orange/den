import { createHash } from "crypto";
import type { HeldAction, HeldCheck } from "./approval-routes.js";
import { line, reviewLines } from "./review-lines.js";
import type { CriticalArea } from "./approval-policy.js";

export interface TryResult {
  ok: boolean;
  exitCode: number | null;
  ready: boolean;
  lines: string[];
}

export interface ServiceTryDeps {
  workspaceActive: (name: string) => boolean;
  workspaceExists: (name: string) => boolean;
  activateWorkspace: (name: string) => void;
  serviceTarget: (
    service: string,
    workspace?: string,
  ) =>
    | { ok: true; address: string; command?: string }
    | { ok: false; error: string };
  tryService: (
    address: string,
    workspace?: string,
    takeOver?: boolean,
  ) => Promise<TryResult>;
}

export function serviceTryAction(
  d: ServiceTryDeps,
  h: {
    str: (v: unknown) => string | undefined;
    wsArg: (v: unknown) => string | undefined;
    nameOk: (n: string) => boolean;
  },
): HeldAction {
  const { str, wsArg, nameOk } = h;
  return {
    check(a, _who, o): HeldCheck {
      const service = str(a.service);
      if (!service)
        return { ok: false, error: "give service: <repo> or <repo>/<service>" };
      const workspace = wsArg(a.workspace);
      if (workspace !== undefined && !nameOk(workspace))
        return {
          ok: false,
          error: `project "${str(a.workspace)}" needs at least one letter or digit`,
        };
      if (workspace !== undefined && !d.workspaceExists(workspace))
        return { ok: false, error: `there is no project "${workspace}"` };
      if (a.take_over !== undefined && typeof a.take_over !== "boolean")
        return { ok: false, error: "take_over is true or false" };
      const takeOver = a.take_over === true;
      const t = d.serviceTarget(service, workspace);
      if (!t.ok) return { ok: false, error: t.error };
      const up = createHash("sha256")
        .update(`${t.address}\n${t.command ?? ""}`)
        .digest("hex")
        .slice(0, 32);
      if (o?.again && a.up === undefined)
        return {
          ok: false,
          error: `this request for ${t.address} doesn't say which "up" command it was asked for, so the Allow is not for one: ask again`,
        };
      if (a.up !== undefined && a.up !== up)
        return {
          ok: false,
          error: `the "up" command of ${t.address} changed after this was asked, so the Allow is not for it: ask again`,
        };
      const activates =
        workspace !== undefined && !d.workspaceActive(workspace);
      return {
        ok: true,
        args: {
          service: t.address,
          ...(workspace ? { workspace } : {}),
          ...(takeOver ? { take_over: true } : {}),
          up,
        },
        ...(takeOver ? { areas: ["secrets" as CriticalArea] } : {}),
        summary: `start ${t.address}${workspace ? ` in project "${workspace}"` : ""}${activates ? ` (this activates ${workspace})` : ""}${takeOver ? " (taking over the old Den's generated secrets)" : ""}`,
        params: {
          service: t.address,
          ...(workspace ? { workspace } : {}),
          ...(activates ? { activates: "1" } : {}),
          ...(takeOver ? { take_over: "1" } : {}),
        },
        ...reviewLines([
          ...(activates
            ? [
                line(
                  `Activates the project "${workspace}" first, so it can run.`,
                  "ap.det.service_try.activates",
                  { project: workspace! },
                ),
              ]
            : []),
          line(
            `Runs the service's local "up", as the Services page's Start does.`,
            "ap.det.service_try.up",
          ),
          ...(takeOver
            ? [
                line(
                  "Takes over the generated secrets the Den that runs the edge kept for this stack, when it is stopped there and this Den has none.",
                  "ap.det.service_try.takeOver",
                ),
              ]
            : []),
          ...(t.command
            ? [
                line(`Command: ${t.command}`, "ap.det.service_try.command", {
                  command: t.command,
                }),
              ]
            : []),
          line(
            `Den reports the exit code and the last lines of its output.`,
            "ap.det.service_try.reports",
          ),
        ]),
      };
    },
    async run(a) {
      const workspace = wsArg(a.workspace);
      if (workspace && !d.workspaceActive(workspace))
        d.activateWorkspace(workspace);
      return d.tryService(String(a.service), workspace, a.take_over === true);
    },
  };
}
