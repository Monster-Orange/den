import { PLACES, atPlace } from "../shared/place-links.js";

const pane = () => atPlace("Settings › Access", PLACES.accessWaiting);

export const approveNeedsBrowser = () =>
  `Approving a device needs a person's signed-in browser: open ${pane()} in a browser where you're signed in, and approve it there.`;

export const approveNotAgent = (view: boolean) =>
  `Only a person approves a device, from a signed-in browser (${pane()}). An agent${view ? "'s view" : ""} can't.`;

export const fixtureCannotApprove = () =>
  `The fixture person can't approve a device: a person approves it from a signed-in browser (${pane()}).`;

export const pairLinkLead = () =>
  `To let this browser in, approve it from a browser that is already signed in: open ${pane()} there and approve the code below.`;

export const claimSetUp = (title: string) =>
  `${title} is already set up, so the setup link doesn't sign in by itself any more. Approve this browser from one that is signed in: ${pane()}, then the code below.`;

export const setupLinkGone = (cli: string) =>
  `This setup link was used or has expired. If you didn't open it yourself, someone else may have: check ${atPlace("Settings › Access › Linked devices", PLACES.accessDevices)}. Sign in below, or run \`${cli} web claim-link\` in your own terminal for a new one.`;

export const panes = {
  access: pane,
  pair: () => atPlace("Settings › Access", PLACES.accessPair),
  agentView: () => atPlace("Settings › Access", PLACES.accessAgentView),
  test: () =>
    atPlace("Settings › Access › Set up test person", PLACES.accessTestInstall),
};
