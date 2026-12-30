import type * as http from "node:http";
import { NotificationStore } from "../notifications/notifications.js";
import { readUserConfig, writeUserConfig } from "../shared/den-config.js";
import { getStateDir } from "../shared/paths.js";
import { fixturePersonOf, notAPersonOf } from "../sign-in/request-guard.js";
import { readBodyCapped, sendJson } from "../ui/server/http-helpers.js";
import { ACCOUNT_SUBJECT } from "./account-held.js";
import { patchPairChoices } from "./account-pairs.js";

export const DECIDE_PATH = "/api/agents/account-pairs/decide";
const BODY_MAX = 4096;

export async function accountPairDecideRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<boolean> {
  if (notAPersonOf(req) || fixturePersonOf(req)) {
    sendJson(res, { ok: false, code: "not_a_person" }, 403);
    return true;
  }
  let body: unknown = null;
  try {
    body = JSON.parse((await readBodyCapped(req, BODY_MAX)) ?? "null");
  } catch {
    body = null;
  }
  const user = readUserConfig();
  const r = patchPairChoices(user, getStateDir(), [body]);
  if (!r.ok) {
    sendJson(res, { ok: false, error: r.error }, 400);
    return true;
  }
  writeUserConfig(user);
  r.audit();
  const { from, to } = body as { from: number; to: number };
  new NotificationStore(getStateDir()).remove(
    (n) => n.subject === `${ACCOUNT_SUBJECT}-${from}-${to}`,
  );
  sendJson(res, { ok: true });
  return true;
}
