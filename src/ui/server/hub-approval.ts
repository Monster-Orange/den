import {
  approvalKeys,
  approvalNoticeText,
  approvalVersion,
  LOCAL_PREFIX,
  type Delivery,
  type DeliveryOwner,
} from "../../shared/hub/hub-delivery.js";

export interface SettleDeps {
  approvedAbout: (
    agent: string,
    workspace: string,
    keys: string[],
    version?: number,
  ) => { agent: string; key: string }[];
  log: (line: string) => void;
  workspaceOf: (agent: string) => string | null;
  owner: () => DeliveryOwner | null;
  takeLocal: (dv: Delivery) => Promise<boolean>;
}

export async function settleApproval(
  dv: Delivery,
  d: SettleDeps,
): Promise<void> {
  const ws = d.workspaceOf(dv.agent);
  const o = d.owner();
  if (!ws || !o) return;
  for (const c of d.approvedAbout(
    dv.agent,
    ws,
    approvalKeys(dv),
    approvalVersion(dv),
  )) {
    const other = c.agent !== dv.agent;
    d.log(
      `hub approval: cleared ${c.agent}'s question (delivery ${dv.id}, kind ${dv.kind ?? "comment"}, names ${c.key})${other ? "; told it" : ""}`,
    );
    if (other)
      await d.takeLocal({
        ...dv,
        id: `${LOCAL_PREFIX}approval:${dv.id}:${c.agent}`,
        agent: c.agent,
        text: approvalNoticeText(dv, o),
      });
  }
}
