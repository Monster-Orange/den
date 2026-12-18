import { describe, expect, it } from "@jest/globals";
import * as w from "../../../src/sign-in/access-words.js";
import {
  IN_A_SESSION,
  IN_DEN,
  NOT_CHECKED,
  NOT_LOOPBACK,
} from "../../../src/sign-in/person-here.js";
import { AGENT_REFUSAL } from "../../../src/sign-in/claim-code.js";
import { agentViewOffText } from "../../../src/shared/agent-view.js";
import { PLACES } from "../../../src/shared/place-links.js";

const WAITING = PLACES.accessWaiting;
const PAIR = PLACES.accessPair;

describe("issue 3117: the Access pane is a link wherever a message names it", () => {
  it("the approve refusals and the sign-in page lines carry the approve-a-device link", () => {
    for (const text of [
      w.approveNeedsBrowser(),
      w.approveNotAgent(false),
      w.approveNotAgent(true),
      w.fixtureCannotApprove(),
      w.pairLinkLead(),
      w.claimSetUp("Den"),
      w.panes.access(),
    ])
      expect(text).toContain(WAITING);
  });

  it("an expired setup link points to the linked devices", () => {
    expect(w.setupLinkGone("den")).toContain(PLACES.accessDevices);
  });

  it("the person-only command refusals carry the add-a-device link", () => {
    for (const text of [
      NOT_CHECKED(),
      IN_A_SESSION(),
      IN_DEN(),
      NOT_LOOPBACK(),
      AGENT_REFUSAL(),
    ])
      expect(text).toContain(PAIR);
  });

  it("the test-person button and the agent view switch are links too", () => {
    expect(w.panes.test()).toContain(PLACES.accessTestInstall);
    expect(agentViewOffText("den")).toContain(PLACES.accessAgentView);
  });
});
