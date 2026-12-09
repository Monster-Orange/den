import type * as http from "http";
import { readBody, sendJson, send400 } from "../ui/server/http-helpers.js";
import {
  readWorkspacesFile,
  writeWorkspacesFile,
  parseAddress,
} from "./environment-manager/workspaces.js";
import { readCatalog } from "./environment-manager/catalog.js";
import { recordRemovedFromWorkspace } from "./environment-manager/default-workspace.js";
import { keepRemoved, restoreRemoved } from "./removed-services.js";

export async function removeServiceRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  try {
    const body = await readBody(req);
    const { workspace, address } = JSON.parse(body) as {
      workspace?: string;
      address?: string;
    };
    if (!address) return send400(res, "address required");

    const file = readWorkspacesFile();
    const wsName = workspace ?? file.focus ?? file.active[0];
    if (!wsName || !file.workspaces[wsName])
      return send400(res, `project "${wsName ?? ""}" not found`);

    const services = file.workspaces[wsName].services;
    const catalog = readCatalog();
    const before = { ...services };
    recordRemovedFromWorkspace(
      file,
      wsName,
      parseAddress(address, catalog).repoName,
    );
    if (services[address] !== undefined) {
      delete services[address];
    } else {
      for (const key of Object.keys(services)) {
        if (parseAddress(key, catalog).repoName === address) {
          delete services[key];
        }
      }
    }
    writeWorkspacesFile(file);
    const undo = keepRemoved(wsName, before, services);
    return sendJson(res, { ok: true, ...(undo ? { undo } : {}) });
  } catch (e) {
    return send400(res, `Invalid request: ${(e as Error).message}`);
  }
}

export async function restoreServiceRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  try {
    const { workspace, restore } = JSON.parse(await readBody(req)) as {
      workspace?: string;
      restore?: string;
    };
    const file = readWorkspacesFile();
    const ws = workspace ? file.workspaces[workspace] : undefined;
    const services =
      ws && typeof restore === "string"
        ? restoreRemoved(restore, workspace!, ws.services)
        : null;
    if (!ws || !services)
      return sendJson(
        res,
        { ok: false, error: "there is nothing to put back" },
        409,
      );
    ws.services = services;
    writeWorkspacesFile(file);
    return sendJson(res, { ok: true });
  } catch (e) {
    return send400(res, `Invalid request: ${(e as Error).message}`);
  }
}
