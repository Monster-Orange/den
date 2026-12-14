import { LOGIN_ENV_ROWS } from "./settings-rows-login-env.js";
import { SERVER_ROWS } from "./settings-rows-server.js";
import { PAGE_ROWS } from "./settings-rows-pages.js";
import { AGENT_ROWS } from "./settings-rows-agents.js";
import { withAccountPane } from "./account-rows.js";
import { sectionOf } from "./settings-layout.js";
import { restartResultHtml } from "/updates/ui/restart-result.js";

export { restartResultHtml };

export const SETTING_LEVELS = [
  { id: "den", label: "This Den", order: 10 },
  { id: "projects", label: "All projects", order: 20 },
  { id: "project", label: "This project", order: 30 },
];

export const DEN_SETTING_CATEGORIES = [
  {
    id: "appearance",
    level: "den",
    label: "Appearance",
    order: 10,
    description: "Mode follows your system unless you pick one.",
  },
  {
    id: "editor",
    level: "den",
    label: "Editor & terminal",
    order: 20,
    description:
      "Where ↗ opens a repository and >_ opens a terminal to a service.",
  },
  {
    id: "navigation",
    level: "den",
    label: "Navigation",
    order: 30,
    description:
      "Hide pages you never use and choose their order. Pins sit at the top of the rail.",
  },
  {
    id: "graph",
    level: "den",
    label: "Graph",
    order: 40,
    description:
      "How the graph is laid out, and how the Projects page shows its projects. The pages' own controls set these too.",
  },
  {
    id: "workspace",
    level: "project",
    label: "General",
    order: 80,
    description: "This project's own name, links and look.",
  },
  {
    id: "agents",
    level: "den",
    label: "Agents",
    order: 55.7,
    description:
      "The runtimes agents run on, installed first. Paths you set are this machine's only: for everywhere, or for one project, which wins.",
  },
  {
    id: "hub",
    level: "den",
    label: "Hub",
    order: 55.5,
    description:
      "Den Hub is where your company's docs, mocks, comments and approvals live. Connect this install, and every agent can search and publish there, and gets the comments and decisions on its work.",
  },
  {
    id: "notifications",
    level: "den",
    label: "Notifications",
    order: 56,
    description:
      "What shows in the bell and counts on its badge. These are your own choices. Off means no bell item and no badge. The activity trail still records it.",
  },
  {
    id: "alerts-server",
    level: "den",
    label: "Alert delivery",
    order: 56.2,
    description:
      "How this Den gets alerts to your open tabs and devices: how long it waits, how long a push is kept, and how many tabs get them. They apply to the whole Den.",
  },
  {
    id: "access",
    level: "den",
    label: "Access",
    order: 54,
    description:
      "Reach this Den from your other devices: sign in with GitHub as its owner, or pair a device with a one-time link. On localhost nothing asks.",
  },
  {
    id: "embed",
    level: "den",
    label: "Embedding",
    order: 58.5,
    description:
      "Let other web apps link to your agents. A link fills an agent's message box. Nothing is sent until you press Send.",
  },
  {
    id: "secrets",
    level: "den",
    label: "Secrets",
    order: 58,
    description:
      "Where this machine gets the credentials Den resolves secrets with. Per machine (config/local/user.yml); only the source is shown, never a secret.",
  },
  {
    id: "server",
    level: "den",
    label: "Server",
    order: 54.5,
    description: "The Den app on this computer.",
  },
  {
    id: "updates",
    level: "den",
    label: "Updates",
    order: 54.6,
    description: "When Den updates itself.",
  },
  {
    id: "tests",
    level: "den",
    label: "Tests",
    order: 54.7,
    description: "Where and when agents' test runs happen.",
  },
  {
    id: "github",
    level: "den",
    label: "GitHub",
    order: 54.8,
    description: "How Den watches GitHub for your agents.",
  },
  {
    id: "projects",
    level: "projects",
    label: "Projects",
    order: 70,
    description: "Your projects: their order, and how each links to Hub.",
  },
  {
    id: "defaults",
    level: "projects",
    label: "Defaults",
    order: 75,
    description:
      "What every project gets until it sets its own. A project's own setting wins.",
  },
  {
    id: "project-agents",
    level: "project",
    label: "Agents",
    order: 85,
    description:
      "This project's agents: how many, their mode, which writes need your Allow, and extra tools.",
  },
];

export const DEN_SETTINGS = [
  ...LOGIN_ENV_ROWS,
  ...SERVER_ROWS,
  ...PAGE_ROWS,
  ...AGENT_ROWS,
].flatMap((r) => {
  const category = sectionOf(r);
  return category ? [{ ...r, category }] : [];
});

export function registerDenSettings(shell) {
  for (const c of DEN_SETTING_CATEGORIES) shell.registerSettingsCategory(c);
  for (const r of DEN_SETTINGS) shell.registerSetting(withAccountPane(r));
}
export {
  drawPushDevices,
  seenAgo,
  deviceWords,
  deviceLine,
  waitingLine,
  typedPairCode,
  pairCodeReady,
  approveRefusal,
} from "./settings-ui-devices.js";
export { skillPackEdits } from "./settings-ui-gates.js";
export {
  testInstallsHereHtml,
  applyKeepRunning,
  keepTokenLine,
  appKeyWhen,
  accountLine,
  accountName,
  keepTokenHtml,
  SETUP_TOKEN_CMD,
} from "./settings-ui-access.js";
export {
  RUNTIME_SOURCE,
  runtimeRowHtml,
  runtimeFocusFrom,
  withArticle,
  rotTargetName,
  rotPickItems,
  rotationValue,
  rotationHtml,
} from "./settings-ui-runtimes.js";
export {
  hubAddressProblem,
  hubConnectWords,
  hubDenUrlHtml,
  hubHtml,
  restartOfferHtml,
} from "./settings-ui-hub.js";
export {
  denWideModeHtml,
  projectModeHtml,
  projectMcpHtml,
  appFeedsHtml,
  projectOrderHtml,
  projectNameCheck,
  hubNamesStale,
  projectNameHtml,
  pnameRenameHtml,
  projectColourHtml,
  hubUncoveredHtml,
} from "./settings-ui-projects.js";
export { addressHtml } from "./settings-ui-address.js";
export {
  HUBP_CREATE,
  HUB_PICK_HREF,
  hubProjectHtml,
  hubLinkAllHtml,
  hubLinkResultText,
  hubGithubHtml,
  hubReviewAsks,
  hubPickerHtml,
  hubReviewHtml,
  hubReviewResultHtml,
} from "./settings-ui-hub-project.js";
