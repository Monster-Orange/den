import {
  setAgentPinned,
  setMineOrder,
  setPinOrder,
} from "../shared/agents/pins.js";
import { AgentError, type AgentsResolved } from "./deps-cli.js";
import type { AgentMove } from "../shared/agents/order.js";
import { orderAgent } from "./rows-cli.js";
import { agentRecord } from "./import-create-cli.js";

const FIELDS = ["to", "pinned", "within", "shown"];

export async function orderVerb(
  d: AgentsResolved,
  ws: string,
  id: string,
  body: Record<string, unknown>,
  moveOf: (v: unknown) => AgentMove | null,
): Promise<{ what: string; result: Record<string, unknown> }> {
  for (const k of Object.keys(body))
    if (!FIELDS.includes(k))
      throw new AgentError(
        `${k}: unknown field (order takes to, pinned, within and shown)`,
        { usage: true },
      );
  if (body.pinned !== undefined) {
    if (typeof body.pinned !== "boolean")
      throw new AgentError("pinned is true or false", { usage: true });
    agentRecord(d, id, ws);
    const pins = setAgentPinned(id, body.pinned);
    return {
      what: `${body.pinned ? "pin" : "unpin"} ${id} in ${ws}`,
      result: { pinned: body.pinned, pins },
    };
  }
  if (body.within !== undefined) {
    if (body.within !== "pinned" && body.within !== "mine")
      throw new AgentError("within is pinned or mine", { usage: true });
    if (!Array.isArray(body.shown))
      throw new AgentError("shown is the ids now on screen, in order", {
        usage: true,
      });
    agentRecord(d, id, ws);
    const order =
      body.within === "pinned"
        ? setPinOrder(body.shown)
        : setMineOrder(body.shown);
    return { what: `move ${id} in ${body.within}`, result: { order } };
  }
  const to = moveOf(body.to);
  if (to === null)
    throw new AgentError(
      "to is up, down, top, bottom, a place from 1, {before: <id>} or {after: <id>}",
      { usage: true },
    );
  const r = await orderAgent(d, ws, id, to);
  return {
    what: `move ${id} in ${ws} to ${r.position} of ${r.of}`,
    result: r,
  };
}
