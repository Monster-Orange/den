import type * as http from "http";
import {
  groupsView,
  type HubGroupsDeps,
} from "../../shared/hub/hub-groups-view.js";
import { sendJson } from "./http-helpers.js";

export {
  defaultHubGroupsDeps,
  groupsView,
  type HubGroupsDeps,
} from "../../shared/hub/hub-groups-view.js";

export const HUB_GROUPS_PATH = "/api/hub/groups";

export async function hubGroupsRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  d: HubGroupsDeps,
): Promise<true> {
  const method = (req.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    res.setHeader("Allow", "GET");
    sendJson(res, { ok: false, error: "use GET" }, 405);
    return true;
  }
  const fresh = /[?&]fresh=1(&|$)/.test(req.url ?? "");
  sendJson(res, await groupsView(d, { fresh }));
  return true;
}
