import type { AgentsResolved } from "../agents/deps-cli.js";
import type { sendFirstInstruction } from "../agents/input-cli.js";
import { listRecords } from "../shared/agents/records.js";
import { typeIntoAgent } from "./send.js";

type Send = typeof typeIntoAgent;
type Queued = (agent: string, text: string) => Promise<boolean>;

const waitingIn =
  (d: AgentsResolved): Queued =>
  async (agent, text) =>
    (await (await import("./shared.js")).sharedOutbox(d))
      .status(agent)
      .some(
        (m) =>
          m.text === text && (m.state === "waiting" || m.state === "handed"),
      );

export const noticeViaOutbox =
  (send: Send = typeIntoAgent, queued?: Queued): typeof sendFirstInstruction =>
  async (d: AgentsResolved, sessionId, _runtime, text) => {
    const rec = listRecords(d.stateDir()).find(
      (r) => r.session?.id === sessionId,
    );
    if (!rec) return false;
    if (await (queued ?? waitingIn(d))(rec.id, text)) return false;
    return send(d, rec.id, text, {
      onDraft: "refuse",
      recordId: rec.recordId,
      sender: { kind: "den" },
    });
  };

export const sendNotice = noticeViaOutbox();
