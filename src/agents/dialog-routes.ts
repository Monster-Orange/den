import * as http from "http";
import { redactSecrets } from "../secrets/redact.js";
import { screenText } from "../shared/agents/trust-prompt.js";
import { sendJson } from "../ui/server/http-helpers.js";
import { openDialog } from "./dialog-watch.js";

export const DIALOG_SCREEN_PATH = "/api/agents/screen";

export function dialogScreenRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  keep: ((workspace: string) => boolean) | null | undefined,
  ioAllowed: boolean,
): true {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET");
    sendJson(res, { ok: false, error: "method not allowed" }, 405);
    return true;
  }
  if (!ioAllowed) {
    sendJson(
      res,
      { ok: false, code: "no_access", error: "No terminal access." },
      403,
    );
    return true;
  }
  const agent =
    new URL(req.url ?? "/", "http://localhost").searchParams.get("agent") ?? "";
  const seen = openDialog(agent);
  if (!seen || (keep && !keep(seen.workspace))) {
    sendJson(
      res,
      { ok: false, code: "no_dialog", error: "No dialog is open there." },
      404,
    );
    return true;
  }
  sendJson(res, {
    ok: true,
    agent,
    workspace: seen.workspace,
    screen: redactSecrets(screenText(seen.screen)),
    dialog: {
      question: seen.question,
      choices: seen.choices,
      text: seen.text,
    },
  });
  return true;
}
