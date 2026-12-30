import {
  readConversationPage,
  type ConversationPage,
} from "../shared/agents/conversation-view.js";
import { getRuntime } from "../shared/agents/runtimes.js";
import { agentRecord } from "./import-create-cli.js";
import type { AgentsResolved } from "./agent-ops.js";

type Unsupported = { supported: false; reason: "runtime" | "no_record" };

export function readAgentConversation(
  d: AgentsResolved,
  id: string,
  ws: string,
  q: URLSearchParams,
): ({ supported: true } & ConversationPage) | Unsupported {
  const rec = agentRecord(d, id, ws);
  const rt = getRuntime(rec.runtime);
  if (!rt?.conversationFile) return { supported: false, reason: "runtime" };
  const file = rt.conversationFile(rec, d.env);
  if (!file) return { supported: false, reason: "no_record" };
  const before = q.get("before");
  try {
    return {
      supported: true,
      ...readConversationPage(file, {
        ...(before !== null && /^\d+$/.test(before)
          ? { before: Number(before) }
          : {}),
        limit: Number(q.get("limit") ?? "") || undefined,
      }),
    };
  } catch {
    return { supported: false, reason: "no_record" };
  }
}
