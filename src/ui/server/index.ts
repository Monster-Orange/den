
import { BORN_AS_TEST_INSTALL } from "../../test-installs/test-install-birth.js";
import {
  takeTestInstallLaunchFlag,
  takeTestResolveLaunch,
  testInstallRestartEnv,
} from "../../test-installs/test-install-launch.js";
import { patchSkillPacksBody, skillPacksData } from "../../projects/skill-pack-settings.js";
import { maskSecretLine } from "../../secrets/secret-values.js";
import { createLogRing } from "../../logs-audit/log-ring.js";
import {
  COACH_ROUTES,
  handleCoachRoute,
  type CoachRouteDeps,
} from "../../coach/coach-routes.js";
import { runCoach } from "../../coach/run.js";
import {
  applyLinkOf,
  applyStateOf,
  applyViewOf,
  type ApplyView,
  linkApply,
  readApplyLinks,
  type ApplyState,
} from "../../coach/applies.js";
import {
  COACH_APPLY_ROUTES,
  handleCoachApplyRoute,
  type CoachApplyDeps,
} from "../../coach/coach-apply-routes.js";
import { readCoachReport } from "../../coach/store.js";
import {
  dismissFinding,
  undismissFinding,
  coachApplyFor,
  openFindings,
  readDismissals,
} from "../../coach/findings.js";
import {
  COACH_DEFAULTS,
  type CoachSettings,
} from "../../coach/settings.js";
import {
  healthCacheTtlMs,
  healthPollSeconds,
} from "../../projects/health-poll.js";
import { menuLoadTimeoutMs } from "../../shared/menu-load.js";
import { line, reviewLines } from "../../approvals/review-lines.js";
import { workspaceUrl as workspaceUrlIn } from "../../edge/workspace-url.js";
import {
  handleNotificationRoutes,
  isNotificationPath,
} from "../../notifications/notification-routes.js";
import { handleAppFeedRoutes, isAppFeedPath } from "../../apps/app-feed-routes.js";
import { githubWatchConfigView } from "../../github/watch/settings.js";
import {
  handleGithubWatchRoutes,
  isGithubWatchPath,
} from "../../github/github-watch-routes.js";
import {
  agentStateDeps,
  alertFeed,
  attentionDetail,
  attentionActivity,
  attentionWaiting,
  notificationDeps,
} from "../../notifications/notification-service.js";
import type { UpdateWait } from "../../updates/update-check.js";

import {
  isUpdateAsk,
  securityUpdateNote,
  backNoteHeldNote,
  BACK_NOTE_HELD_SUBJECT,
  staleUpdateAsk,
  updateWaitNotes,
} from "../../updates/update-check.js";
import { applyKeepAlive } from "../../shared/http/keep-alive.js";
import { deliveryHeld, typingHeld } from "../../notifications/attention.js";
import { pausedAgents, startContextWatch } from "./context-watch-service.js";
import { contextWatchSettings } from "../../shared/agents/context-watch.js";
import {
  crashLoopSettings,
  markCleanStop,
  markStopped,
  recordBoot,
  runByServiceManager,
} from "../../updates/crash-loop.js";
import { patchCliRows } from "../../shared/settings-cli-rows.js";
import { personOnlyFields } from "../../shared/settings-who.js";
import {
  composeHealthTarget,
  containerCheckLabel,
  type ComposeHealthTarget,
  type ContainerHealthTarget,
} from "../../projects/stacks/compose-health.js";
import { healthCheckFields, type HealthCheckType } from "../../projects/health-row.js";
import { notCheckedReason } from "../../doctor/not-checked.js";
import { repoHasRuntime } from "../../projects/repo-kind.js";
import * as http from "http";
import { EventEmitter } from "events";
import { checkIntent } from "../../shared/agents/permissions.js";
import * as net from "net";
import * as fs from "fs";
import * as os from "os";
import { lookup as dnsLookup } from "dns/promises";
import {
  listWaitingInstalls,
  testPersonSetupAction,
  type TestPersonSetupDeps,
} from "../../test-installs/test-person-held.js";
import { auditConfig } from "../../logs-audit/config-audit.js";
import { userConfigPath } from "../../shared/den-config.js";
import { agentsLimitsData } from "../../shared/agents-limits-data.js";
import {
  ownProjectCap,
  setProjectCap,
} from "../../shared/agents/project-cap.js";
import { readWebSecret } from "../../sign-in/web-secret.js";
import {
  TEST_ANNOUNCE_ENV_KEY,
  installIdOf,
  listAnnounced,
  SETUP_GRANT_MAX_SECONDS,
  announceDir,
  announceTestInstall,
  takeSetupGrant,
  unannounceTestInstall,
} from "../../test-installs/test-install-grant.js";
import {
  TEST_RESOLVE_ENV_KEY,
  parseTestResolve,
  setTestResolve,
  testResolveIgnored,
  testResolver,
  writeTestResolveState,
} from "../../test-installs/test-resolve.js";
import * as path from "path";
import semver from "semver";
import { edgeProofChecker, holdEdgeTrust } from "../../edge/proof.js";
import { edgeKeyDirs } from "../../edge/key-dirs.js";
import { registerInstall, registryDir } from "../../shared/install-registry.js";
import {
  giveOwnStateDir,
  stateDirShared,
  writeConnectNext,
} from "../../secrets/state-folder.js";
import { startupFolderWarnings } from "../../shared/startup-folders.js";
import {
  checkStateFolderOwn,
  runStateFolderOwn,
  type StateFolderOwnDeps,
} from "../../secrets/state-folder-held.js";
import {
  markEdgeProofRotated,
  rotateEdgeProofAtStart,
  syncEdgeProof,
} from "../../edge/runtime.js";
import {
  bridgeGateway,
  bridgeLine,
  bridgeStateFile,
  bridgeWanted,
  writeBridgeState,
  type BridgeOutcome,
} from "../../edge/bridge-listen.js";
import {
  firstCheckDelay,
  readCheckState as readCheckStateSync,
  scheduleUpdateChecks,
  tickBegun,
  writeCheckState as writeCheckStateSync,
} from "../../updates/update-check-state.js";
import { execFile, execFileSync, spawn, spawnSync } from "child_process";
import { fileURLToPath } from "url";
import { envSelector } from "../../projects/environment/env-selector.js";
import { moduleScanner } from "../../gate/test-discovery/module-scanner.js";
import { resolveFieldEnv } from "../../gate/perf/optional-fields.js";
import { testRunner } from "../../gate/cli/test-runner.js";
import { discoverRepos } from "../../gate/pillars/smoke/discover.js";
import { planSuites } from "../../gate/pillars/suites/run.js";
import {
  listReposWithManifests,
  listServicesWithManifests,
  workspaceNames,
} from "../../projects/manifest/workspace-manifests.js";
import {
  awsProfileEnv,
  loadAwsProfiles,
} from "../../projects/environment/aws-profiles.js";
import { loadCurrentPerfRunReport } from "../../gate/perf/report-store.js";
import type {
  Pillar,
  Environment,
  LogSource,
  ResolvedService,
  WorkspaceConfig,
} from "../../shared/types/index.js";
import { getRunDonePayload } from "../../gate/perf-report.js";
import { oldKindWarning } from "../../gate/run-outcome.js";
import {
  readCatalog,
  resolveRepoGhSlug,
} from "../../projects/environment-manager/catalog.js";
import {
  getActiveWorkspace,
  getActiveWorkspaces,
  activateWorkspace,
  createWorkspace,
  resolveWorkspaceInput,
  getFocusedWorkspaceName,
  getWorkspaceByName,
  isWorkspaceActive,
  listWorkspaceServices,
  readWorkspacesFile,
  writeWorkspacesFile,
  resolveDepAddress,
  parseAddress,
  readManifestAnyBranch,
  workspacesOverridingAgentMode,
  workspaceEventFeedsRaw,
} from "../../projects/environment-manager/workspaces.js";
import {
  parseScope,
  scopeKey,
  pollView,
  inViewMarker,
  scopePayload,
  scopeView,
  storedView,
} from "../../projects/environment-manager/scope.js";
import { findServiceContainerAsync } from "../../projects/environment-manager/service-container.js";
import { gitReadsAtOnce } from "../../shared/git-reads.js";
import { readRepoHeads } from "../../gate/test-sources.js";
import {
  resolveHistorySource,
  ensureSnapshot,
  readPageBefore,
  searchSystemHistory,
  pruneDeadSnapshots,
  isSafeServiceName,
  tailArgv,
} from "../../logs-audit/log-history.js";
import { resolveServiceInProjects } from "../../projects/environment-manager/service-in-projects.js";
import {
  containerTarget,
  pingContainerCheck,
  pingHttp,
  pingShellCheck,
  TimeoutStreaks,
  prewarmHealthTls,
} from "../../projects/environment-manager/health.js";
import {
  runServiceCommand,
  prepareServiceSecretEnv,
  resolveService,
  listDaemons,
  unregisterDaemon,
  checkServiceHealth,
  loadDaemonsFromFile,
  pruneDeadDaemonsAsync,
  daemonRootOf,
  daemonStaleReason,
  runningContainerBasesAsync,
  isInteractiveServiceCommand,
  rewriteLegacyOpctlKillCommandForContainer,
  shouldDetachServiceCommand,
} from "../../projects/environment-manager/service-runner.js";
import { reapDeadDaemons } from "../../projects/daemon-reaper.js";
import { runningDockerNamesAsync } from "../../projects/environment-manager/opctl.js";
import { restoreNote } from "../../updates/restore-note.js";
import { servicesRestoreOnBoot } from "../../projects/environment-manager/restore-on-boot.js";
import { queueConfig, restartQueue } from "./restart-queue-service.js";
import {
  heldManifestsDir,
  readManifest,
} from "../../projects/manifest/read-manifest.js";
import {
  getServiceLogRoot,
  spawnStreaming,
  getServiceLogPath,
} from "../../shared/process/spawn-streaming.js";
import {
  assertDenConfigValid,
  getReposRoot,
  sectionConfigError,
  readDenConfig,
  readMcpConfig,
  orgEnvironments,
  readServerAgentConfig,
  migrateSelfUpdate,
  readAgentsConfig,
  setUserEnvHoldExisting,
  addUserEnvAllow,
  setUserAgentSandbox,
  setUserSandboxOn,
  TOKEN_PEER_WAIT_MS_DEFAULT,
  UPDATE_WAIT_SECONDS_DEFAULT,
  isProductionEnv,
  isLocalEnabled,
  readUserConfig,
  readInstallMode,
  resolveInstallMode,
  type DenConfig,
  type InstallMode,
  mergeUserConfig,
  type UserConfig,
  writeUserConfig,
  panesReconnect,
  agentsListWaits,
  agentsKeepRunningAfterLogout,
  testGrantSeconds,
  uiRestartWaitSeconds,
  readWebServiceConfig,
  webUrlCheckSeconds,
  readReleaseConfig,
  resolveReleaseTarget,
  writeUserReleaseConfig,
  type ReleaseConfig,
  readWebKeepAliveSeconds,
  WEB_KEEP_ALIVE_SECONDS_DEFAULT,
  shellPathTimeoutMs,
  agentsResume,
  agentsShellPathTimeoutSeconds,
  agentsDraftHoldMaxMinutes,
  heldWriteWaitMinutes,
  readSessionsConfig,
} from "../../shared/den-config.js";
import { useNotificationConfig } from "../../notifications/notifications.js";

useNotificationConfig(() => readUserConfig().notifications);
import {
  CONFIG_ERROR_STATUS,
  configErrorBody,
  isConfigError,
} from "../../shared/config-error.js";
import { readOrgView } from "../../projects/org.js";
import {
  ENGINE_PACKAGE,
  engineVersion,
  getDistRoot,
  getEngineRoot,
  getProfile,
  getStateDir,
} from "../../shared/paths.js";
import { enginePath } from "../../shared/engine.js";
import {
  releaseService,
  DEPLOYS_OFF_MESSAGE,
  type DeployPlanEntry,
  type ReleaseEvent,
} from "../../updates/release-service.js";
import { deploySessions } from "../../updates/release-deploy-session.js";
import {
  denCliCommand,
  hasDenHostsEntry,
  spawnDetachedWebRestart,
  webServerEnv,
} from "../../edge/web-command.js";
import { recordInvocation } from "../../logs-audit/dev-metrics/emit.js";
import { validateManifest } from "../../projects/manifest/validate-manifest.js";
import { validateAtPath } from "../../projects/manifest-validate-path.js";
import { depService } from "../../projects/manifest/deps.js";
import {
  placementRefusal,
  resolveHealthCheck,
  servicePlacement,
  type Expect,
  type Placement,
} from "../../projects/manifest/placement.js";
import {
  readSudoFromVault,
  saveSudoToVault,
  sudoRef,
  sudoVaultStatus,
  sudoVaultWhere,
  SUDO_REF_NAME,
} from "../../sign-in/auth/sudo-vault.js";
import {
  notConfiguredMessage,
  opTokenSourceSetting,
  secretsConfigWarnings,
} from "../../secrets/stores/index.js";
import { DEN_BANNER_LINES, DEN_SUBTITLE } from "../../shared/banner.js";
import {
  GateLockBusy,
  GateStore,
  gateLocked,
  checkGatePatch,
  serverFreeMemory,
  serverSwapUsedGb,
  type GateSettingsPatch,
} from "../../gate/store.js";
import { realDocker } from "../../gate/ephemeral.js";
import {
  gateBoxOps,
  gateRunnerEntryOp,
  gateRunnerTokenOp,
  handleGateRoutes,
  isGatePath,
} from "../../gate/gate-routes.js";
import { RunnerTokens } from "../../gate/runner-tokens.js";
import { actorLabel } from "../../sign-in/agent-actor.js";
import {
  actorSuffix,
  recordAction,
  recordQueuedAuditRow,
  recordSentAuditRow,
  recordAgentRefusal,
  recordCrossWorkspace,
  repoAtPath,
  setAuditSink,
  setAsideOldTrail,
  setAuditFile,
  AUDIT_FILE,
} from "../../logs-audit/audit.js";
import { setConfigAuditSink } from "../../logs-audit/config-audit.js";
import { cliAuditRequest } from "../../logs-audit/audit-cli-route.js";
import {
  droppedDetail,
  QUEUE_DROPPED_VERB,
  rememberSentAuditCopy,
  sentAuditBudget,
  startAuditQueueIntake,
  wasSentAuditCopy,
} from "../../logs-audit/audit-queue.js";
import { handleReadonlyRoutes } from "../../projects/readonly-routes.js";
import {
  defaultOnboardRouteDeps,
  handleOnboardRoutes,
  type OnboardRouteDeps,
} from "../../projects/onboard-routes.js";
import {
  agentPrincipalOf,
  AGENT_VIEW_CLIENT,
  agentFocusMoved,
  agentFocusedReadRefusal,
  agentFocusRefusal,
  agentRefusal,
  agentRowFilter,
  auditActorOf,
  notAPersonOf,
  fixturePersonOf,
  markOperatorAct,
  operatorActOf,
  bindRefusal,
  checkRequest,
  isDockerBridgeAddress,
  isLoopbackAddress,
  isLoopbackBind,
  localNet,
  principalOf,
  requestIsHttps,
  unmanagedEdgeHttps,
  sessionRequestAllowed,
  setPrincipal,
  signinMessage,
  storedPrincipal,
  type GuardContext,
  type GuardResult,
  type Via,
  viewAgent,
} from "../../sign-in/request-guard.js";
import {
  fixtureGrantAccess,
  testInstallsListAccess,
} from "../../test-installs/test-installs-access.js";
import {
  clientRequestId,
  createRequestLedger,
  ledgerGate,
  ledgerOwner,
  validRequestId,
} from "../../logs-audit/request-ledger.js";
import {
  rotateWebSecret,
  verifyPersonToken,
  WebSecretStore,
} from "../../sign-in/web-secret.js";
import {
  ACTOR_TOKEN_PREFIX,
  agentTokenLive,
  checkActorToken,
  sessionPid,
  revokeAllActorTokens,
} from "../../sign-in/actor-token.js";
import {
  checkLoginCode,
  deviceName,
  ignoredConfigWarning,
  localhostOrigin,
  loginCodeNonce,
  loginLink,
  LOGIN_CODE_MAX_TTL_MS,
  mintLoginCode,
  readWebAuthConfig,
  safeNext,
  sessionIdPrefix,
  WebSessionStore,
  withApproveKey,
  type SessionVia,
  type WebAuthConfig,
  SessionStoreUnreadable,
  SESSIONS_LOCK_WAIT_MS,
} from "../../sign-in/web-session.js";
import {
  checkFixtureCode,
  FIXTURE_LABEL,
  FIXTURE_LINK_PARAM,
  FIXTURE_PRINCIPAL,
  fixtureKeyFingerprint,
  fixtureScopeRefusal,
  fixtureSessionExpired,
  notTestInstallRefusal,
  setupFixturePerson,
  testInstallBinding,
  testInstallByHandRefusal,
  verifiedFixtureKey,
} from "../../test-installs/fixture-person.js";
import {
  FIXTURE_SETUP_SECRET_ENV_KEY,
  SETUP_SECRET_AUDIT,
  SetupSecret,
  setupSecretRefusal,
  writeFixtureMadeBy,
} from "../../test-installs/fixture-setup-secret.js";
import {
  AGENT_VIEW_LINK_NOTE,
  AGENT_VIEW_LINK_PARAM,
  AGENT_VIEW_LINK_TTL_MS,
  AgentViewCodes,
  agentViewExpired,
  agentViewOffText,
  agentViewRefusedText,
  agentViewScopeRefusal,
  isAgentViewLink,
} from "../../shared/agent-view.js";
import {
  dropPendingRecord,
  hasForwardingHeaders,
  OPERATOR_LABEL,
  OPERATOR_PRINCIPAL,
  operatorAct,
  operatorRefusal,
  testBedAsker,
  verifiedCreationRecord,
  writeCreationRecord,
} from "../../test-installs/test-operator.js";
import {
  inTestPersonScope,
  notTestBedRefusal,
  TEST_PERSON_HEADER,
  testPersonCredentialRefusal,
} from "../../test-installs/test-person.js";
import { routeClass, routePattern } from "../../sign-in/route-classes.js";
import {
  callerKind,
  lagLine,
  lagWatch,
  rateLimit,
  slowRequestLine,
} from "../../logs-audit/slow-log.js";
import { envName, readEnv } from "../../shared/profile.js";
import {
  readSessionCookie,
  sessionSetCookie as sessionCookieLine,
} from "../../sign-in/session-cookie.js";
import {
  browserSession,
  logoutCookies,
  sessionCookieFor,
} from "../../sign-in/view-cookie.js";
import {
  localHttpsAddress,
  NamedAddressWatch,
  type NamedAnswer,
} from "../../edge/named-address.js";
import {
  kitPage,
  kitSiteDir,
  serveSiteFile,
  serveUiAsset,
  sitePage,
} from "../../page-kit/ui-assets.js";
import {
  PERSON_GRANT_ROUTES,
  approverAllowed,
  personGrantAllowed,
} from "../../approvals/approvals.js";
import {
  migrateWebUrl,
  notSetLine,
  readWebUrl,
  setWebUrl,
  type WebUrlChange,
} from "../../edge/web-url.js";
import { peopleWebUrl } from "../../shared/agent-links.js";
import { tellHubDenUrl } from "../../hub-link/hub-den-url.js";
import { webUrlSetAction } from "../../edge/web-url-held.js";
import {
  adoptAllowed,
  handleWebUrlRoutes,
  offeredAlias,
} from "../../edge/web-url-routes.js";
import {
  aliasCandidates,
  isLoopbackUrl,
} from "../../edge/web-url-check.js";
import {
  handleAccountsRoute,
  handleKeepRunningRoutes,
  handleSignInTokenRoute,
  noteKeepRunningOffer,
} from "./keep-running-routes.js";
import { handleEdgeUpRoute } from "../../edge/edge-up-routes.js";
import { handleAddressRoutes } from "../../edge/address-routes.js";
import {
  identityAnswer,
  identityKey,
  probeIdentity,
} from "../../sign-in/den-identity.js";
import {
  addressCheckSettings,
  checkAddress,
  cliLanguage,
  edgeUncheckedLine,
  isEdgeAddress,
  portState,
  statedAddress,
} from "../../edge/address-check.js";
import { containerState } from "../../edge/runtime.js";
import { sh as edgeSh } from "../../edge/exec.js";
import { runEdgeUp } from "../../edge/up.js";
import {
  agentTokenStatus,
  clearAgentToken,
  dropStaleEnvTokenRecord,
  saveAgentToken,
  TOKEN_DOCS,
  TOKEN_RUNTIME,
} from "../../shared/agents/signin-token.js";
import {
  accountsView,
  accountLabel,
  addAccount,
  removeAccount,
  saveAccountToken,
  setAccountOrder,
  signInRuntime,
} from "../../shared/agents/signin-accounts.js";
import { getRuntime, runtimeIds } from "../../shared/agents/runtimes.js";
import { accountNameOf } from "../../shared/agents/catalog.js";
import {
  agentGitIdentityValue,
  agentKeyInForce,
} from "../../shared/agents/git-signing.js";
import { serviceJobState } from "../../doctor/doctor-where.js";
import { cmdService, detachedRunner } from "../../projects/service-command.js";
import {
  decideReport,
  handleReportRoutes,
  machineSection,
  publicSearchOpen,
  reportAgentOf,
  runGh,
  shotReaderOf,
  type ReportRouteDeps,
} from "../../reports/report-routes.js";
import { reportHeld } from "../../reports/report-held.js";
import { publicRepoVisibility, repoVisibilities } from "../../reports/report-visibility.js";
import { orgMask, orgPatterns } from "../../shared/org-names.js";
import {
  filedTextHits,
  filedTextRefusal,
  needsFiledCheck,
  type FiledHit,
  type FiledText,
  installOwnNames,
} from "../../github/filed-text-check.js";
import {
  feedbackSettings,
  readFeedbackSettings,
} from "../../reports/report-store.js";
import { reportShotHub } from "../../reports/report-shot-hub.js";
import {
  shotKeepDays,
  shotLimits,
  shotStore,
} from "../../reports/report-shots.js";
import { ClaimNonces, checkClaimCode } from "../../sign-in/claim-code.js";
import {
  ATTEST_NONCES_FILE,
  attestRedirect,
  attestReturn,
  checkAttestCode,
  mintAttestCode,
} from "../../sign-in/attest-code.js";
import type { ClaimRules } from "../../github/github-routes.js";
import {
  expiringTokenWarning,
  githubClientId,
  githubEndpoints,
  noClientIdMessage,
  GITHUB_SIGNIN_DOCS,
} from "../../github/github-app.js";
import { githubDeviceClient } from "../../github/github-device.js";
import { readWebOwner } from "../../sign-in/web-owner.js";
import { FirstRun } from "../../sign-in/first-run.js";
import { signinMethods } from "../../sign-in/signin-methods.js";
import { ownerNameFromGithub } from "../../github/owner-github.js";
import { noRuleMessage, unclaimedSigninReason } from "../../github/github-routes.js";
import { DeviceFlows, type Decide } from "../../sign-in/device-flows.js";
import {
  decideFlow,
  handleGithubRoutes,
  isGithubRoute,
} from "../../github/github-routes.js";
import { PairRequests, pairUnseenMs } from "../../sign-in/pair-requests.js";
import { LoginWaits } from "../../sign-in/login-waits.js";
import {
  CREATE_REFUSED,
  denAddressOf,
  handlePairRoutes,
  isPairRoute,
} from "../../sign-in/pair-routes.js";
import {
  meshNameOf,
  pairEventDetail,
  SIGNIN_REQUEST_VERB,
} from "../../sign-in/signin-request-log.js";
import { mayWriteSessions } from "../../sign-in/session-writes.js";
import {
  cliCommand,
  cliPrefix,
  isIpLiteral,
  machineLabel,
  parseMachineName,
  sshCommand,
  sshLogin,
  sshTarget,
  sshUser,
} from "../../shared/cli-command.js";
import { graphPrefs, patchStoredGraph } from "../../projects/graph-prefs.js";
import {
  agentsLayout,
  helpersShown,
  patchAgentsLayout,
  coachCounts,
  patchCoachPrefs,
  patchHelpersShown,
} from "./agents-layout-pref.js";
import {
  bellFoldDays,
  bellKinds,
  patchBellFoldDays,
  patchBellKinds,
} from "../../notifications/bell-prefs.js";
import {
  forgetHubToken,
  hubTokenProblem,
  patchHubAllowTools,
  patchHubGroups,
  hubGroupsMode,
  patchHubUrl,
  readHubConfig,
  type HubConfig,
} from "../../hub-link/hub.js";
import { patchHubDeliveryLoop } from "../../hub-link/hub-loop.js";
import { serverHubAgentTokens } from "../../hub-link/hub-agent-tokens.js";
import { syncAgentGrantNote } from "../../hub-link/hub-agent-grant.js";
import { editorOpen, patchEditorOpen } from "../../projects/editor-open-pref.js";
import {
  contextUrlProblem,
  embedSettings,
  frameHeaders,
  patchEmbed,
} from "../../apps/embed-settings.js";
import {
  appKeyOps,
  handleEmbedRoutes,
  type EmbedWaiting,
} from "../../apps/embed-routes.js";
import { ServerKeys } from "../../apps/embed-server-keys.js";
import { handleAgentLink } from "./agent-link-routes.js";
import { graphPageHtml } from "../../projects/graph-page.js";
import { terminalLinkRedirect, terminalsPageHtml } from "../../sessions/terminals-page.js";
import {
  fixtureSave,
  mergeShellPrefs,
  prunedFixturePins,
  writeFixturePins,
  pinnedItems,
  shellPrefs,
  storedShell,
  pinProjectsOf,
  type PinProjects,
} from "./shell-prefs.js";
import { distributionSettings, userWebPort } from "./settings-distribution.js";
import {
  appearancePrefs,
  mergeAppearancePrefs,
  storedAppearance,
} from "./appearance-prefs.js";
import {
  activeTheme,
  handleThemeRoutes,
  type ThemeRouteDeps,
} from "./theme-routes.js";
import { findTheme } from "./theme-runtime.js";
import {
  UI_LANGUAGES,
  isUiLanguage,
  localizePage,
  uiLanguage,
} from "../../shared/ui-language.js";
import { isTimeZone, timeZonePref, zonePage } from "./time-zone-pref.js";
import { singleFlight } from "../../shared/http/single-flight.js";
import { graphOrder } from "../../projects/graph-order.js";
import { clearReadCache, enableReadCache } from "../../shared/read-cache.js";
import { buildServicesList, type ServicesList } from "../../projects/services-list.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ROOT = getDistRoot();
const DIST_PUBLIC_DIR = path.join(__dirname, "public");
const SOURCE_PUBLIC_DIR = enginePath("src/ui/server/public");
const PUBLIC_DIR = fs.existsSync(path.join(DIST_PUBLIC_DIR, "index.html"))
  ? DIST_PUBLIC_DIR
  : SOURCE_PUBLIC_DIR;
const REPORT_DIR = path.join(ROOT, "playwright-report");

interface HealthResult {
  repo: string;
  service: string;
  label: string;
  url: string | null;
  check?: string;
  repoPath: string;
  mode: "dev-managed" | "managed";
  isEntrypoint: boolean;
  ok: boolean | null;
  pending?: boolean;
  status?: number;
  ms?: number;
  error?: string;
  redirect?: string;
  why?: string;
  openUrl?: string | null;
  links?: OpenLink[];
  runs: Placement["runs"];
  target: Placement["target"];
  focused?: boolean;
  workspaces?: string[];
  inView?: boolean;
}

let gitUserKept: { name?: string; email?: string } | null = null;
function gitUser(): { name?: string; email?: string } {
  if (gitUserKept) return gitUserKept;
  const get = (k: string) => {
    try {
      return (
        execFileSync("git", ["config", "--global", "--get", k], {
          encoding: "utf-8",
          timeout: 2000,
          stdio: ["ignore", "pipe", "ignore"],
        }).trim() || undefined
      );
    } catch {
      return undefined;
    }
  };
  gitUserKept = { name: get("user.name"), email: get("user.email") };
  return gitUserKept;
}

function viewerRewrite(
  host: string | undefined,
): (r: HealthResult) => HealthResult {
  let edge: { domain: string; aliases: string[] } | null = null;
  try {
    const cfg = readEdgeConfig();
    edge = { domain: cfg.domain, aliases: cfg.aliases ?? [] };
  } catch {
    /* empty */
  }
  if (!edge || !edge.aliases.length) return (r) => r;
  const { domain, aliases } = edge;
  const fix = (u: string) => rehost(u, domain, host, aliases);
  return (r) => ({
    ...r,
    openUrl: r.openUrl ? fix(r.openUrl) : r.openUrl,
    links: r.links?.map((l) => ({ ...l, url: fix(l.url) })),
  });
}

function healthForViewer(
  host: string | undefined,
): (r: HealthResult) => HealthResult {
  const rewrite = viewerRewrite(host);
  const inView = inViewMarker(scopeView());
  return (r) => ({ ...rewrite(r), inView: inView(r.workspaces) });
}

const healthTimeouts = new TimeoutStreaks();
const healthCache = new Map<string, { results: HealthResult[]; at: number }>();
const healthInFlight = new Map<
  string,
  {
    run: Promise<HealthResult[]>;
    landed: HealthResult[];
    listeners: Set<(r: HealthResult) => void>;
  }
>();
let startupPrune: Promise<void> = Promise.resolve();
const SERVICES_CACHE_TTL_MS = 2_000;
const READ_CACHE_TTL_MS = 5_000;
enableReadCache(READ_CACHE_TTL_MS);
const servicesCache = singleFlight<ServicesList>(SERVICES_CACHE_TTL_MS);
function healthCacheKey(env: Environment, workspace: string | null): string {
  return `${env}|${workspace ?? `*:${scopeKey(pollView())}`}`;
}
import {
  LOG_SWEEP_INTERVAL_MS,
  DEFAULT_PORT,
  CLI_SPAWN_TIMEOUT_MS,
  DAEMON_QUICK_EXIT_MS,
  DAEMON_RETRY_DELAY_MS,
  DAEMON_SHUTDOWN_GRACE_MS,
  LIVE_TAIL_LINES,
  HEALTH_CHECK_TIMEOUT_MS,
  HOSTED_HEALTH_CHECK_TIMEOUT_MS,
} from "../../shared/constants.js";

const PORT = parseInt(process.env.PORT ?? String(readWebPortSafe()), 10);

const SERVER_STARTED_AT = Date.now();
const STALE_CACHE_TTL_MS = 2_000;
let _staleCache: { at: number; stale: boolean; scanned: number } | null = null;

function scanNewestTs(dir: string): { newest: number; count: number } {
  let newest = 0;
  let count = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop() as string;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (e.name === "node_modules" || e.name === "public") continue;
        stack.push(path.join(d, e.name));
      } else if (e.name.endsWith(".ts")) {
        try {
          const m = fs.statSync(path.join(d, e.name)).mtimeMs;
          if (m > newest) newest = m;
          count++;
        } catch {
          /* empty */
        }
      }
    }
  }
  return { newest, count };
}

function computeStale(): { stale: boolean; scanned: number } {
  const now = Date.now();
  if (_staleCache && now - _staleCache.at < STALE_CACHE_TTL_MS) {
    return { stale: _staleCache.stale, scanned: _staleCache.scanned };
  }
  const { newest, count } = scanNewestTs(enginePath("src"));
  const stale = newest > SERVER_STARTED_AT;
  _staleCache = { at: now, stale, scanned: count };
  return { stale, scanned: count };
}
const SILENT = process.argv.includes("--silent");
const VERBOSE =
  process.argv.includes("--verbose") || process.env.DEN_LOG === "verbose";

const LOG_RING = createLogRing(500);

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1b\[[0-9;]*m/g;
function stripAnsi(s: string): string {
  return s.replace(ANSI_RE, "");
}

function pushLog(kind: string, text: string, actor?: string): void {
  LOG_RING.push(kind, text, actor);
}

let serverLogCap = { at: 0, bytes: serverLogMaxBytes(null) };
const toServerLogFile = serverLogWriter({
  stateDir: () => getStateDir(),
  maxBytes: () => {
    if (Date.now() - serverLogCap.at > 60_000) {
      let user: unknown = null;
      try {
        user = readUserConfig();
      } catch {
        /* empty */
      }
      serverLogCap = { at: Date.now(), bytes: serverLogMaxBytes(user) };
    }
    return serverLogCap.bytes;
  },
});

const STDOUT_IS_FILE = fdIsFile(1);
const toWebLog = webLogWriter({
  stdoutIsFile: () => STDOUT_IS_FILE && !outputLost(),
  writeStdout: (s) => void process.stdout.write(s),
  path: () => webLogPath(getStateDir(), product().cli),
});

const slowOnce = rateLimit({ windowMs: 60_000, now: Date.now });

function noteSlowRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  ms: number,
  left = false,
): void {
  if (ms < SERVER_LOG_LIMITS.slow_request_ms.min) return;
  if (ms < serverLogSetting(readUserConfigSafe(), "slow_request_ms")) return;
  if (String(res.getHeader("content-type") ?? "").includes("event-stream"))
    return;
  const method = (req.method ?? "GET").toUpperCase();
  const pattern = routePattern(method, pathname);
  const more = slowOnce(`${method} ${pattern}`);
  if (more === null) return;
  const caller = callerKind(storedPrincipal(req));
  serverLog(
    slowRequestLine({ method, pattern, ms, caller, more, left }),
    "warn",
  );
}

function readUserConfigSafe(): unknown {
  try {
    return readUserConfig();
  } catch {
    return null;
  }
}

function startLagWatch(): void {
  const lagOnce = rateLimit({ windowMs: 60_000, now: Date.now });
  lagWatch({
    everyMs: 250,
    now: () => performance.now(),
    setInterval,
    clearInterval: (t) => clearInterval(t as NodeJS.Timeout),
    onLag: (late) => {
      if (late < SERVER_LOG_LIMITS.event_loop_lag_ms.min) return;
      if (late < serverLogSetting(readUserConfigSafe(), "event_loop_lag_ms"))
        return;
      const more = lagOnce("lag");
      if (more !== null) serverLog(lagLine(late, more), "warn");
    },
  });
}

function serverLog(line: string, kind: string = "info", actor?: string): void {
  const msg = maskSecretLine(line);
  pushLog(kind, msg, actor);
  const onStdout = !SILENT && !outputLost();
  if (onStdout) process.stdout.write(stdoutLine(msg));
  toWebLog(kind, stripAnsi(msg), onStdout);
  if (SILENT) toServerLogFile(kind, stripAnsi(msg));
}

guardStdio(() => beginShutdown("SIGPIPE"));

const themeDeps: ThemeRouteDeps = {
  roots: () => ({ distRoot: getDistRoot(), engineRoot: getEngineRoot() }),
  prefs: () => appearancePrefs(readUserConfig().appearance),
  distributionTheme: () => readBrand().theme,
  warn: (line) => serverLog(line, "warn"),
  denFavicon: path.join(kitSiteDir(), "favicon.ico"),
};
setHtmlFill((html) => {
  let mode = "system";
  let def = "dark";
  let lang = uiLanguage(undefined);
  let zone: string | null = null;
  try {
    const user = readUserConfig();
    lang = uiLanguage(user.language);
    zone = timeZonePref(user.time_zone);
    mode = appearancePrefs(user.appearance).mode;
    def = activeTheme(themeDeps)?.theme.default_mode ?? "dark";
  } catch {
    /* empty */
  }
  let out = zonePage(sitePage(kitPage(localizePage(html, lang))), zone)
    .split("@@DEN_MODE@@")
    .join(mode)
    .split("@@DEN_DEFAULT_MODE@@")
    .join(def);
  try {
    assertDenConfigValid();
  } catch (e) {
    if (isConfigError(e))
      out = out.replace(
        '<div id="den-shell"',
        () => '<div id="den-shell" data-config-invalid="1"',
      );
  }
  if (EDGE_EXPOSED)
    out = out.replace(
      '<div id="den-shell"',
      () =>
        `<div id="den-shell" data-edge-exposed="${escAttr(edgeExposedMessage(WEB_AUTH.edgeUnattested))}"`,
    );
  const engine = engineCheck();
  if (engine.stale)
    out = out.replace(
      '<div id="den-shell"',
      () =>
        `<div id="den-shell" data-engine-stale="${escAttr(JSON.stringify(engineBanner(engine)))}"`,
    );
  return out;
});

const ENGINE = engineWatch(getEngineRoot);
setAssetVersion(ENGINE.loaded.version);

let onboardDeps: OnboardRouteDeps | null = null;
function engineCheck(): EngineCheck {
  return ENGINE.check();
}
function engineBanner(c: EngineCheck): {
  loaded: string | null;
  onDisk: string | null;
  message: string;
} {
  return {
    loaded: c.loaded.version,
    onDisk: c.onDisk.version,
    message: engineStaleMessage(c, product().cli),
  };
}
function escAttr(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function sendErrorPage(
  _req: http.IncomingMessage,
  res: http.ServerResponse,
  data: Omit<ErrorPageData, "time" | "version" | "engine">,
): void {
  const engine = engineCheck();
  const full: ErrorPageData = {
    ...data,
    time: new Date().toISOString(),
    version: engine.loaded.version,
    ...(engine.stale ? { engine: engineBanner(engine) } : {}),
  };
  if (res.headersSent) {
    res.end();
    return;
  }
  const off =
    data.status === 421 ||
    data.code === "signin_required" ||
    data.code === "edge_starting";
  serveFile(
    res,
    path.join(PUBLIC_DIR, "error.html"),
    (html) => {
      const page = fillErrorPage(html, full);
      return off
        ? page.replace(
            '<div id="den-shell"',
            () => '<div id="den-shell" data-api-off="1"',
          )
        : page;
    },
    data.status,
  );
}

setAuditSink((line, actor) =>
  serverLog(line, "lifecycle", actor ? actorLabel(actor) : undefined),
);
let trailSetAside = 0;
try {
  trailSetAside = setAsideOldTrail(getStateDir()).moved;
} catch (e) {
  console.error(
    `the older activity trail could not be set aside: ${String(e)}`,
  );
}
try {
  setAuditFile(path.join(getStateDir(), AUDIT_FILE));
} catch (e) {
  console.error(`[server] the audit file could not be read: ${String(e)}`);
}
if (trailSetAside)
  recordAction(null, {
    verb: "audit",
    detail:
      "the activity trail written before every row was redacted is set aside, where agents can't read it",
  });
setConfigAuditSink((row) => void recordAction(null, row));
const CLI_AUDIT_BUDGET = sentAuditBudget();
startAuditQueueIntake(getStateDir(), (row) => void recordQueuedAuditRow(row), {
  seen: wasSentAuditCopy,
  onDropped: (c) =>
    void recordAction(null, {
      verb: QUEUE_DROPPED_VERB,
      detail: droppedDetail(c),
    }),
});

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;

function logTimestamp(): string {
  return dim(new Date().toLocaleTimeString("en-US", { hour12: false }));
}

function logStatus(code: number): string {
  if (code < 300) return green(String(code));
  if (code < 400) return yellow(String(code));
  return red(String(code));
}

const STATIC_EXTS = new Set([
  ".html",
  ".js",
  ".css",
  ".ico",
  ".map",
  ".png",
  ".svg",
  ".woff",
  ".woff2",
]);

function pinProjects(): PinProjects {
  let all: Record<string, { services?: object; repos?: object }> = {};
  try {
    all = readWorkspacesFile().workspaces ?? {};
  } catch {
    /* empty */
  }
  return pinProjectsOf(all);
}

function allWorkspaceCheckouts(
  keep: (ws: string) => boolean = () => true,
): ResolvedService[] {
  const catalog = readCatalog();
  return Object.entries(readWorkspacesFile().workspaces)
    .filter(([name]) => keep(name))
    .flatMap(([name, config]) => listWorkspaceServices(config, catalog, name));
}

function agentRepoRefusal(
  req: http.IncomingMessage,
  repos: readonly string[],
): string | null {
  const keep = agentRowFilter(req);
  if (!keep) return null;
  let mine: Set<string>;
  try {
    mine = new Set(allWorkspaceCheckouts(keep).map((c) => c.repoName));
  } catch {
    mine = new Set();
  }
  const other = repos.find((r) => !mine.has(r));
  return other === undefined
    ? null
    : `${principalOf(req) ?? "this agent"} can read the repos of its own projects only, not "${other.replace(/[^\x20-\x7e]/g, "?").slice(0, 80)}".`;
}

const CONFIG_FREE_ROUTES = new Set([
  "/api/server-info",
  "/api/session",
  "/api/session/logout",
  "/api/web/sessions",
  "/api/web/logout",
  "/api/server-log",
  "/api/changelog",
  "/api/web/restart",
  "/api/settings",
  "/api/web-url",
  "/api/web-url/probe",
  "/api/web-url/adopt",
  "/api/themes",
  "/api/scope",
  "/api/workspaces/settings",
  "/api/sudo-password/status",
  "/api/environments",
  "/api/edge",
  "/api/den-identity",
  "/api/edge/address",
  "/api/edge/address/check",
  "/api/edge/address/take-over",
]);

const CONFIG_FREE_PAGES = new Set(["/settings", "/settings.html", "/logs"]);

import {
  setSudoPassword,
  realSudoPath,
  clearSudoPassword,
  clearSudoShims,
  sweepStaleSudoDirs,
  closeLockForThisRequest,
  inRequestLockScope,
  getSudoEnv,
  prewarmSudo,
  hasSudoPassword,
  hasPasswordlessSudo,
  watchSudo,
} from "../../secrets/sudo-store.js";
sweepStaleSudoDirs();
import {
  guardStdio,
  isLostOutputError,
  outputLost,
  requestShutdown,
} from "../../updates/shutdown-guard.js";

let sudoInVault = false;

import {
  makeLogsPrivate,
  sweepLogs,
} from "../../shared/process/log-rotation.js";
import {
  readBody,
  readBodyCapped,
  readMethodOnly,
  sendJson,
  sendMethodNotAllowed,
  SERVED_METHODS,
  serveFile,
  serveUntrustedFile,
  UNTRUSTED_FILE_HEADERS,
  send400,
  send404,
  setHtmlFill,
  setAssetVersion,
} from "./http-helpers.js";
import { orgOf, listOrgs } from "../../projects/manifest/service-links.js";
import {
  engineStaleMessage,
  engineWatch,
  type EngineCheck,
} from "../../updates/engine-stamp.js";
import {
  fillErrorPage,
  jsonApiErrors,
  newRequestId,
  pluginForPath,
  routeTemplate,
  wantsHtmlPage,
  type ErrorPageData,
} from "./http-errors.js";
import {
  githubOrgFor,
  readOrgContext,
  resolveAllWorkspaceOrgs,
  withOrgMembership,
} from "../../projects/environment-manager/workspace-org.js";
import {
  readLatestSummary,
  securityReportsDir,
} from "../../gate/pillars/security/findings.js";

import { parseChangelog } from "../../updates/changelog-parser.js";

import { GitHubService } from "../../github/github-service.js";
import { EditorManager, SUPPORTED_LANGUAGES } from "../../projects/editor-manager.js";
import {
  handleWorkspaceRoutes,
  workspaceCreateRefusal,
} from "../../projects/workspace-routes.js";
import { setFixtureTestInstall } from "../../test-installs/fixture-projects.js";
import {
  createApprovalQueue,
  askHeld,
  handleApprovalRoutes,
  isApprovalPath,
  notePolicyRun,
  type HeldActions,
  type HeldCheck,
} from "../../approvals/approval-routes.js";
import {
  heldLapsed,
  heldLost,
  noteHeldWithdrawn,
  syncHeldBell,
} from "../../notifications/held-bell.js";
import { bellGateOverruns } from "../../gate/gate-overrun-bell.js";
import {
  ISSUE_WRITE_PATH,
  handleIssueWriteRoute,
  type IssueWriteDeps,
} from "../../github/issue-write-routes.js";
import {
  IssueWriteLimit,
  issueWriteSettings,
  ISSUE_WRITES_VISIBILITY_MINUTES,
} from "../../github/issue-write.js";
import { defaultInstallLabel } from "../../hub-link/hub-connect.js";
import {
  listRecords as listAgentRecords,
  readRecord as readAgentRecord,
} from "../../shared/agents/records.js";
import {
  askEnvHold,
  envAllowKeepOp,
  envHoldOnOp,
  wouldHold,
} from "../../shared/agents/env-hold-rollout.js";
import { checkProjectEnvAllow } from "../../shared/agents/env-hold.js";
import { shellEnvNames } from "../../doctor/doctor-env-hold.js";
import { workspaceEntryRaw as workspaceEntryOf } from "../../projects/environment-manager/workspaces.js";
import {
  askSandboxOn,
  legacyAgentIds,
  sandboxOnHeldOp,
} from "../../shared/agents/sandbox-rollout.js";
import {
  checkAgentSandboxSet,
  runAgentSandboxSet,
  writeSandboxNote,
  type SandboxSetDeps,
} from "../../shared/agents/sandbox-set.js";
import {
  checkSettingChange,
  runSettingChange,
  settingChangeDeps,
  settingKind,
  personSetCaps,
  undoSettingChange,
} from "../cli/setting-change.js";
import {
  checkGateSettingsSet,
  runGateSettingsSet,
  type GateSettingsSetDeps,
} from "../../gate/settings-set.js";
import {
  approvalsView,
  patchApprovals,
  pinsAsWatched,
  policyFor,
  readPolicySetting,
  writeTargets,
} from "../../approvals/approval-policy.js";
import { alertSettings, patchAlerts } from "../../notifications/alerts.js";
import {
  SERVER_AGENT_ID,
  serverAgentName,
} from "../../shared/agents/server-agent.js";
import { heldActionsPlus } from "../../agents/agent-stop-held.js";
import {
  agentNameOf,
  checkHubCreateHeld,
  defaultHubCreateDeps,
  hubCreateLook,
  runHubCreateHeld,
} from "../../hub-link/hub-create-routes.js";
import {
  checkHubLinkHeld,
  defaultHubLinkHeldDeps,
  runHubLinkHeld,
} from "../../hub-link/hub-link-held.js";
import { checkHubAddress, runHubAddress } from "../../hub-link/hub-address.js";
import {
  checkVerifyRun,
  handleVerifyRoutes,
  runVerify,
  type VerifyServerDeps,
} from "../../gate/verify-routes.js";
import {
  handleScheduleRoutes,
  isSchedulePath,
  type ScheduleServerDeps,
} from "../../gate/verify-schedule-routes.js";
import { lookupTimeouts } from "../../shared/proc-lookup.js";
import { sessionRootPids } from "../../sign-in/person-here.js";
import {
  denPidsNow,
  personTokenFrom,
} from "../../sign-in/person-token-from.js";
import {
  SERVER_LOG_LIMITS,
  serverLogMaxBytes,
  serverLogSetting,
  serverLogWriter,
} from "../../logs-audit/server-log-file.js";
import { registerDenProcess } from "../../sign-in/den-procs.js";

import { hookCallSettings } from "../../shared/agents/guardrails/hook-call.js";
import {
  agentPeerWait,
  callerLine,
  callerPid,
  forwardedRequest,
  callerMiss,
  peerSettled,
  personCallerRefusal,
  refusalAction,
  tokenCaller,
  watchPeer,
} from "../../sign-in/token-binding.js";
import {
  backMessage,
  recordPageRestart,
  restartMarkerPath,
  selfUpdateAutoAllow,
  selfUpdateAsks,
  takeRestartMarker,
  tellBack,
  writeRestartMarker,
} from "../../updates/server-restart.js";
import type { Approval, ApprovalQueue } from "../../approvals/approvals.js";
import { processPathRules } from "../../projects/onboard-reads.js";
import { handleHubProxy } from "../../hub-link/hub-proxy-routes.js";
import {
  noteHubMcpCall,
  noteHubMcpInit,
  noteHubMcpTools,
} from "../../shared/agents/hub-mcp-connect.js";
import {
  handleAgentRoutes,
  refreshTerminalHost,
  startAgentUpkeep,
  terminalHostRefreshing,
  startLogoutWatch,
  webDeps as agentWebDeps,
} from "../../agents/agent-routes.js";
import { SUBAGENT_START_PATH, handleSubagentStart } from "./subagent-routes.js";
import { SubagentGate } from "../../shared/agents/subagent-gate.js";
import { hostRestartOp } from "../../updates/host-restart-held.js";
import {
  agentInputState,
  checkAgentCreate,
  checkAgentFolder,
  agentRecord,
  checkAgentMode,
  checkPersonaCreate,
  checkPersonaUpdate,
  checkProjectMode,
  checkProjectMcpAdd,
  runProjectMcpAdd,
  checkEventFeedAdd,
  runEventFeedAdd,
  checkEventFeedRemove,
  runEventFeedRemove,
  undoEventFeed,
  checkProjectMcpRemove,
  runProjectMcpRemove,
  checkProjectMcpUpdate,
  runProjectMcpUpdate,
  createAgent,
  runAgentFolder,
  restartAgent,
  runAgentMode,
  runPersonaCreate,
  runPersonaUpdate,
  runProjectMode,
  importSandboxOff,
  runAgentImport,
  personaLookup,
  hubUpstream,
  policyResolver,
  restartResolver,
  modeResolver,
  busyAgentHolds,
  runningAgentIds,
  runningSubagents,
} from "../../agents/agent-ops.js";
import { handleServerAgentRoutes } from "./server-agent-routes.js";
import { freshDen } from "../cli/server-agent-ops.js";
import { loggedPath } from "../../logs-audit/logged-path.js";
import {
  lastRunsByRepo,
  recordRunEnd,
  recordRunStart,
  reposOfRun,
} from "../../gate/run-history.js";
import {
  CHECK_CONCURRENCY,
  CHECK_TIMEOUT_MS,
  runCapped,
  timedOutText,
  withTimeout,
} from "../../projects/check-pool.js";
import {
  handleSessionList,
  handleSessionUpgrade,
  isSessionIoPath,
  needsYouShared,
  sendSessionHttp,
  SESSION_HELPERS_PATH,
  type SessionRouteDeps,
} from "../../sessions/session-routes.js";
import { refuseUpgrade } from "../../shared/http/websocket.js";
import {
  collectLifecycleExec,
  isLifecycleExecCmd,
  streamLifecycleExec,
} from "../../projects/lifecycle-exec.js";
import {
  hasEdgeBlock,
  readEdgeConfig,
  readUnmanagedEdge,
  readWebPort,
} from "../../edge/config.js";
import {
  readAccessLogConfig,
  requestIdOf as traceRequestId,
} from "../../edge/access-log.js";
import { sweepAccessLog } from "../../edge/access-sweep.js";

const EDGE_ACCESS_SWEEP_MS = 1000;
import {
  edgeDomains,
  edgeHttps,
  edgeNames,
  webRouteFindings,
  webRouteHosts,
} from "../../edge/render.js";
import {
  EDGE_SIGNIN_NOTE,
  edgeExposedMessage,
  edgeExposure,
  edgeContainer,
  edgeNetworkSubnets,
  runningEdgeServesApi,
  stopEdgeContainer,
} from "../../edge/exposure.js";
import { edgeStartRetrying, unsureHold } from "../../edge/start.js";
import {
  watchEdgeContainer,
  writeEdgeWatchState,
} from "../../edge/watch.js";
import { edgePeerCache } from "../../edge/edge-peer-cache.js";
import { initLoginPath } from "../../shared/agents/runtime-search.js";
import { nonCanonicalLoopback } from "../../sign-in/loopback-host.js";
import { searchWithoutCsrf } from "../../sign-in/page-token.js";
import {
  linksFor,
  openUrlFor,
  rehost,
  type EdgeOrigin,
  type OpenLink,
} from "../../projects/open-url.js";

import { product } from "../../shared/product.js";
import {
  fdIsFile,
  stdoutLine,
  webLogPath,
  webLogWriter,
} from "../../logs-audit/web-log-file.js";
import { readBrand } from "../../shared/brand.js";
import { launchdSession } from "../../shared/launchd-session.js";
import { writeFileAtomic } from "../../shared/atomic-write.js";
function readWebPortSafe(): number {
  try {
    return readWebPort();
  } catch {
    return DEFAULT_PORT;
  }
}
const github = new GitHubService();
const editors = new EditorManager();
const subagentGate = new SubagentGate({
  maxSubagents: () => {
    const a = readAgentsConfig();
    return a.maxSubagents ?? 2 * a.maxConcurrent;
  },
  respectLoadHold: () => readAgentsConfig().subagentsRespectLoadHold !== false,
  loadCeiling: () => {
    const c = agentsResume().loadCeiling;
    return c > 0 ? c : undefined;
  },
  load1: () => os.loadavg()[0] ?? 0,
  running: () => [],
});



interface TestSource {
  repoName: string;
  repoPath: string;
  branch: string | null;
  shortSha: string | null;
  workspace: string | null;
}

type SourcePillar = Extract<
  Pillar,
  "synthetic" | "smoke" | "journeys" | "security"
>;

function testSourceRepos(
  pillar: SourcePillar,
): ReturnType<typeof discoverRepos> {
  return discoverRepos().filter((repo) => {
    const manifest = repo.manifest as {
      synthetics?: unknown;
      smoke?: Record<string, unknown>;
      journeys?: unknown;
      security?: Record<string, unknown>;
    } | null;
    const matches =
      pillar === "synthetic"
        ? !!manifest?.synthetics
        : pillar === "journeys"
          ? !!manifest?.journeys
          : pillar === "security"
            ? Object.keys(manifest?.security ?? {}).length > 0
            : Object.keys(manifest?.smoke ?? {}).length > 0;
    return matches;
  });
}

async function collectTestSources(pillar: SourcePillar): Promise<TestSource[]> {
  const workspace = getActiveWorkspace()?.name ?? null;
  const repos = testSourceRepos(pillar).map((r) => ({
    repoName: r.repoName,
    repoPath: r.repoPath,
  }));
  const heads = await readRepoHeads(repos, gitReadsAtOnce());
  return heads.map((h) => ({ ...h, workspace }));
}

function formatSourceLine(src: TestSource): string {
  const wsTag = src.workspace ? ` @ ${src.workspace}` : "";
  const branch = src.branch ?? "(no branch)";
  const sha = src.shortSha ? ` (${src.shortSha})` : "";
  return `${src.repoName}${wsTag} · ${branch}${sha} — ${src.repoPath}`;
}


function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = Math.floor(s / 60);
  const rs = Math.round(s - m * 60);
  return `${m}m${rs}s`;
}

function shortRunId(): string {
  return Math.random().toString(36).slice(2, 8);
}

function mirrorLine(runId: string, text: string): void {
  if (!VERBOSE) return;
  process.stdout.write(`  ${dim(`[${runId}]`)} ${stripAnsi(text)}\n`);
}


function denEdgeHosts(): string[] {
  let cfg: ReturnType<typeof readEdgeConfig>;
  try {
    cfg = readEdgeConfig();
  } catch {
    return unmanagedEdge()?.hosts ?? [];
  }
  return webRouteHosts(cfg, new Set([PORT, readWebPortSafe()])).map(
    (r) => r.host,
  );
}

function unmanagedEdge(): ReturnType<typeof readUnmanagedEdge> {
  try {
    return readUnmanagedEdge();
  } catch {
    return null;
  }
}

function edgeIdentity(): { org: string; stateDir: string } {
  try {
    return readEdgeConfig();
  } catch (e) {
    const u = unmanagedEdge();
    if (u) return u;
    throw e;
  }
}

const BIND_HOST = process.env.DEN_BIND_HOST ?? "127.0.0.1";

const WEB_AUTH: WebAuthConfig = (() => {
  try {
    return readWebAuthConfig(getDistRoot(), product().configFile);
  } catch (e) {
    console.error(`\n  ✗ ${(e as Error).message}\n`);
    process.exit(1);
  }
})();

function webAuthNow(): WebAuthConfig {
  try {
    return readWebAuthConfig(getDistRoot(), product().configFile);
  } catch {
    return WEB_AUTH;
  }
}

function claimRulesNow(): ClaimRules {
  const w = webAuthNow();
  return {
    ...(w.ownerGithub ? { ownerGithub: w.ownerGithub } : {}),
    ...(w.allowedGithubOrg ? { allowedGithubOrg: w.allowedGithubOrg } : {}),
    allowedGithubOrgFile: w.allowedGithubOrgFile ?? product().configFile,
  };
}

const ATTEST_NONCES = new ClaimNonces(getStateDir(), ATTEST_NONCES_FILE);

function hostNameOf(req: http.IncomingMessage): string {
  return String(req.headers.host ?? "")
    .toLowerCase()
    .replace(/:\d+$/, "");
}

function spendAttest(req: http.IncomingMessage, code: string): boolean {
  const secret = webSecret.current();
  const host = hostNameOf(req);
  if (!secret || !denEdgeHosts().includes(host)) return false;
  const c = checkAttestCode(code, secret, host);
  return c.ok && ATTEST_NONCES.consume(c.nonce, c.expiresAt);
}

const ATTEST_HOP = "den-attest-hop";
function handleAttest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  guard: GuardResult,
  requestId: string,
): void {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  const refuse = (status: 400 | 403, message: string) =>
    sendErrorPage(req, res, {
      status,
      path: "/attest",
      message,
      code: status === 403 ? "not_this_computer" : "bad_return",
      requestId,
    });
  const named = NAMED.address();
  const onNamed =
    guard.ok &&
    guard.via === "edge" &&
    !!named &&
    new URL(named).hostname === hostNameOf(req);
  if (onNamed) {
    if (!guard.session && guard.principal?.kind !== "person")
      return sendSignedOut(req, res, {
        pathname: "/attest",
        search: url.search,
        scope: "den",
        requestId,
        message: signinMessage("den", product().cli, product().title),
      });
    const raw = url.searchParams.get("return");
    const ret = attestReturn(raw, denEdgeHosts());
    const secret = webSecret.current();
    if (!ret || !raw || !secret)
      return refuse(
        400,
        "That address isn't one of this Den's own. Open this Den at its own address and try again.",
      );
    if (!guard.beyond) {
      res.writeHead(303, {
        Location: attestRedirect(ret, mintAttestCode(secret, ret.host)),
      });
      res.end();
      return;
    }
    const hop = new URLSearchParams({
      return: raw,
      hop: mintAttestCode(secret, ATTEST_HOP),
    });
    res.writeHead(303, {
      Location: `${localhostOrigin(PORT)}/attest?${hop.toString()}`,
    });
    res.end();
    return;
  }
  if (!guard.ok || guard.via !== "loopback" || guard.beyond)
    return refuse(
      403,
      "This works only on the computer this Den runs on, at localhost.",
    );
  const hop = url.searchParams.get("hop");
  if (hop !== null) {
    const secret = webSecret.current();
    const c = secret ? checkAttestCode(hop, secret, ATTEST_HOP) : null;
    if (!c?.ok || !ATTEST_NONCES.consume(c.nonce, c.expiresAt))
      return refuse(
        403,
        `That link was used or has expired. Open ${product().title} at its own address and press This is my computer again.`,
      );
    const ret = attestReturn(url.searchParams.get("return"), denEdgeHosts());
    if (!ret || !secret)
      return refuse(
        400,
        "That address isn't one of this Den's own. Open this Den at its own address and try again.",
      );
    res.writeHead(303, {
      Location: attestRedirect(ret, mintAttestCode(secret, ret.host)),
    });
    res.end();
    return;
  }
  if (!guard.session && guard.principal?.kind !== "person")
    return sendSignedOut(req, res, {
      pathname: "/attest",
      search: url.search,
      scope: "den",
      requestId,
      message: signinMessage("den", product().cli, product().title),
    });
  const ret = attestReturn(url.searchParams.get("return"), denEdgeHosts());
  const secret = webSecret.current();
  if (!ret || !secret)
    return refuse(
      400,
      "That address isn't one of this Den's own. Open this Den at its own address and try again.",
    );
  res.writeHead(303, {
    Location: attestRedirect(ret, mintAttestCode(secret, ret.host)),
  });
  res.end();
}

function loopbackNames(): string[] {
  const names = ["localhost", "127.0.0.1", "[::1]"];
  try {
    if (hasDenHostsEntry(fs.readFileSync("/etc/hosts", "utf-8")))
      names.push(product().cli.toLowerCase());
  } catch {
    /* empty */
  }
  const bind = BIND_HOST.trim().toLowerCase();
  if (net.isIP(bind) && isLoopbackBind(bind))
    names.push(net.isIPv6(bind) ? `[${bind}]` : bind);
  return [...new Set(names)];
}

function lanHosts(): string[] {
  const bind = BIND_HOST.trim().toLowerCase();
  if (isLoopbackBind(bind) || !WEB_AUTH.allowPlainHttpRemote) return [];
  const br = (a: string) => (net.isIPv6(a) ? `[${a}]` : a);
  if (bind !== "0.0.0.0" && bind !== "::")
    return net.isIP(bind) ? [br(bind)] : [bind];
  const out: string[] = [];
  for (const list of Object.values(os.networkInterfaces()))
    for (const a of list ?? [])
      if (!a.internal)
        out.push(br(a.address.toLowerCase().replace(/%.*$/, "")));
  const host = os.hostname().toLowerCase();
  if (host) out.push(host, host.endsWith(".local") ? host : `${host}.local`);
  return [...new Set(out)];
}

async function startBridgeListener(): Promise<void> {
  const record = (o: BridgeOutcome) => {
    try {
      writeBridgeState(getStateDir(), o);
    } catch {
      /* empty */
    }
    serverLog(
      `  ${o.state === "listening" ? "" : "⚠ "}${bridgeLine(o, product().title)}`,
      o.state === "listening" ? "lifecycle" : "warn",
    );
  };
  const wanted = bridgeWanted({
    platform: process.platform,
    setting: WEB_AUTH.bridgeListen,
    bindHost: process.env.DEN_BIND_HOST,
    edgeHere: denEdgeHosts().length > 0,
  });
  if (wanted) {
    if (!wanted.quiet) record({ state: "skipped", why: wanted.why });
    else fs.rmSync(bridgeStateFile(getStateDir()), { force: true });
    return;
  }
  const g = await bridgeGateway(undefined, WEB_AUTH.bridgeProbeSeconds * 1000);
  if ("why" in g) return record({ state: "skipped", why: g.why });
  const srv = net.createServer((sock) => server.emit("connection", sock));
  srv.once("error", (e: NodeJS.ErrnoException) =>
    record({
      state: "skipped",
      why: `it couldn't listen on ${g.address}:${PORT} (${e.code ?? e.message})`,
    }),
  );
  srv.listen(PORT, g.address, () => {
    let plainHttp = true;
    try {
      plainHttp = readEdgeConfig().tls.strategy === "none";
    } catch {
      /* empty */
    }
    record({ state: "listening", address: g.address, plainHttp });
  });
}

function edgeFronted(): boolean {
  try {
    return (
      readEdgeConfig().tls.strategy !== "none" && denEdgeHosts().length > 0
    );
  } catch {
    return false;
  }
}

const webSecret = new WebSecretStore();
const webSessions = new WebSessionStore({
  secret: () => webSecret.current(),
  lockWaitMs: () => 0,
  onProblem: (msg, kind) => {
    serverLog(`  ⚠ ${msg}`, "warn");
    if (kind === "moved-aside")
      recordAction(null, {
        verb: "sessions-reset",
        detail: `${msg}; every browser signs in again`,
      });
  },
});
const FIRST_RUN = new FirstRun({
  stateDir: getStateDir,
  sessionVias: () => webSessions.list().map((s) => s.via ?? "link"),
  ownerLinked: () => readWebOwner(getStateDir()) !== null,
});

let WEB_URL_NOW = { at: 0, url: null as string | null };

function tellHubAddress(url: string): void {
  void tellHubDenUrl(url, {
    hub: async () => (await import("./hub-sync-service.js")).hubAndToken(),
    put: async (h, t, u) =>
      (await import("../../hub-link/hub.js")).hubPutDenUrl(h, t, u),
    stateDir: getStateDir(),
  }).catch(() => undefined);
}

function saveWebUrl(url: string, how?: WebUrlChange): string {
  const saved = setWebUrl(url, undefined, undefined, how);
  WEB_URL_NOW = { at: 0, url: null };
  tellHubAddress(saved);
  return saved;
}
function webUrlNow(): string | null {
  if (Date.now() - WEB_URL_NOW.at > 5_000)
    WEB_URL_NOW = { at: Date.now(), url: readWebUrl()?.url ?? null };
  return WEB_URL_NOW.url;
}
const ADDRESS_WATCH = {
  webUrl: webUrlNow,
  probe: async (url: string): Promise<NamedAnswer> => {
    const s = webSecret.current();
    const st = await checkAddress({
      webPort: PORT,
      wanted: url,
      key: s ? identityKey(s) : null,
      cli: product().cli,
      settings: addressCheckSettings(),
    });
    return st.wantedAnswer;
  },
  cacheMs: () => addressCheckSettings().cacheMs,
  dropAfter: () => addressCheckSettings().dropAfter ?? 2,
  unknownKeepMs: () => addressCheckSettings().unknownKeepMs ?? 300_000,
};
const NAMED = new NamedAddressWatch({
  ...ADDRESS_WATCH,
  onProven: () => {
    try {
      const ended = webSessions.endWhere((x) => x.secure !== true);
      closeSessionSockets(ended);
      if (ended.length)
        serverLog(
          `  ${product().title}'s address is proven: sign-in lives there now; ${ended.length} other sign-in(s) ended`,
          "lifecycle",
        );
    } catch (e) {
      serverLog(
        `  ⚠ sign-ins not made on ${product().title}'s address could not be ended: ${(e as Error).message}`,
        "warn",
      );
    }
  },
  onChange: (st) => {
    try {
      writeFileAtomic(
        path.join(getStateDir(), ADDRESS_PROOF_FILE),
        JSON.stringify({
          proven: st.proven,
          lastAnswered: st.lastAnswered
            ? new Date(st.lastAnswered).toISOString()
            : null,
        }),
        { mode: 0o600 },
      );
    } catch {
      /* empty */
    }
  },
});

const LOCAL_NAMED = new NamedAddressWatch({
  ...ADDRESS_WATCH,
  pick: localHttpsAddress,
});

const LAN_HOSTS = lanHosts();
let EDGE_DIR = { at: 0, dir: null as string | null };
const ADDRESS_PROOF_FILE = "address-proof.json";

function onTheAddress(req: http.IncomingMessage, there: string): boolean {
  return (
    httpsOf(req, "edge") &&
    hostNameOf(req).replace(/\.$/, "") === new URL(there).hostname
  );
}

function addressAliases(): string[] {
  return aliasCandidates(denEdgeRoutes().map((r) => r.url));
}

function aliasHere(req: http.IncomingMessage): string | null {
  if (!httpsOf(req, "edge")) return null;
  const h = hostNameOf(req).replace(/\.$/, "");
  return addressAliases().find((a) => new URL(a).hostname === h) ?? null;
}

function adoptOffer(req: http.IncomingMessage): {
  offer?: { alias: string; current: string | null; loopback: boolean };
} {
  const here = aliasHere(req);
  if (!here) return {};
  const w = readWebUrl();
  const alias = offeredAlias(w, here, [], NAMED.works());
  return alias
    ? {
        offer: {
          alias,
          current: w?.url ?? null,
          loopback: isLoopbackUrl(w?.url),
        },
      }
    : {};
}

async function addressHostKnown(host: string): Promise<boolean> {
  const h = host.toLowerCase().replace(/\.$/, "");
  try {
    const now = readWebUrl();
    if (now && new URL(now.url).hostname.toLowerCase() === h) return true;
  } catch {
    /* empty */
  }
  try {
    const domains = hasEdgeBlock() ? edgeDomains(readEdgeConfig()) : [];
    if (domains.some((d) => h === d || h.endsWith(`.${d}`))) return true;
  } catch {
    /* empty */
  }
  const mine = new Set(
    Object.values(os.networkInterfaces())
      .flat()
      .flatMap((i) => (i ? [i.address.toLowerCase()] : [])),
  );
  try {
    const found = await dnsLookup(h, { all: true });
    return (
      found.length > 0 &&
      found.every(
        (a) =>
          mine.has(a.address.toLowerCase()) ||
          a.address === "::1" ||
          a.address.startsWith("127."),
      )
    );
  } catch {
    return false;
  }
}

function adoptOwner(
  req: http.IncomingMessage,
): { ok: true; who: string } | { ok: false; why: string } {
  const g = checkRequest(req, GUARD, product().cli, product().title);
  if (!g.ok) return { ok: false, why: g.error };
  const p = g.principal;
  const browser = p?.kind === "person-browser" && g.session ? g.session : null;
  const rec = browser
    ? webSessions.list().find((s) => s.key === browser.key)
    : undefined;
  const a = adoptAllowed({
    agent: p?.kind === "agent" || !!auditActorOf(req),
    personToken: p?.kind === "person",
    beyond: g.beyond,
    session: browser
      ? {
          ...(rec?.via ? { via: rec.via } : {}),
          ...(rec?.login ? { login: rec.login } : {}),
        }
      : null,
    ownerLogin: ownerIdentity()?.login ?? null,
  });
  return a.ok
    ? { ok: true, who: `${principalOf(req) ?? "person"} (${a.how})` }
    : a;
}

function httpsOf(req: http.IncomingMessage, via: Via | null): boolean {
  if (requestIsHttps(req, via, EDGE_PROVED(req))) return true;
  const u = via === "edge" ? unmanagedEdge() : null;
  return unmanagedEdgeHttps(req, u && { hosts: u.hosts, fromEdge: peerIsEdge });
}
const EDGE_TRUST: { starting: boolean; held: string | null } = {
  starting: true,
  held: null,
};
const EDGE_UNSURE = unsureHold(EDGE_TRUST);
const EDGE_RECHECK: {
  stopped: boolean;
  timer: ReturnType<typeof setTimeout> | null;
} = { stopped: false, timer: null };
function EDGE_PROVED(req: http.IncomingMessage): boolean {
  const ok = EDGE_PROOF_CHECK(req);
  return ok && !EDGE_TRUST.starting && !EDGE_TRUST.held;
}
const EDGE_PROOF_CHECK = edgeProofChecker(() => {
  if (Date.now() - EDGE_DIR.at > 10_000) {
    let dir: string | null = null;
    try {
      dir = readEdgeConfig().stateDir;
    } catch {
      /* empty */
    }
    EDGE_DIR = { at: Date.now(), dir };
  }
  return EDGE_DIR.dir;
});
let LOCAL_NET = { at: 0, net: localNet() };
let EDGE_NETS: { address: string; netmask: string }[] = [];
function currentLocalNet(): ReturnType<typeof localNet> {
  if (Date.now() - LOCAL_NET.at > 10_000) {
    const here = localNet();
    LOCAL_NET = {
      at: Date.now(),
      net: { own: here.own, bridges: [...here.bridges, ...EDGE_NETS] },
    };
  }
  return LOCAL_NET.net;
}
const EDGE_PEERS = edgePeerCache({
  read: async () => {
    const cfg = edgeIdentity();
    let root = cfg.stateDir;
    try {
      root = fs.realpathSync(root);
    } catch {
      /* empty */
    }
    const c = await edgeContainer({ root, org: cfg.org });
    return c ?? { id: null, addresses: [] };
  },
  watch: (id, on, sinceMs) => watchEdgeContainer(id, on, undefined, sinceMs),
  onWatchState: (st) => {
    try {
      writeEdgeWatchState(readEdgeConfig().stateDir, st);
    } catch {
      /* empty */
    }
  },
  ttlMs: () => {
    try {
      return (readEdgeConfig().addressRecheckSeconds ?? 60) * 1000;
    } catch {
      return 60_000;
    }
  },
});
function peerIsEdge(req: http.IncomingMessage): boolean {
  return EDGE_PEERS.isEdge(req.socket?.remoteAddress);
}
function readEdgeNetworks(): void {
  EDGE_PEERS.start();
  let names: string[];
  try {
    const cfg = readEdgeConfig();
    names = [edgeNames(cfg.org).network, ...cfg.networks];
  } catch {
    const u = unmanagedEdge();
    if (!u) return;
    names = [edgeNames(u.org).network];
  }
  void edgeNetworkSubnets(names)
    .then((nets) => {
      EDGE_NETS = nets;
      LOCAL_NET = { at: 0, net: LOCAL_NET.net };
    })
    .catch(() => undefined);
}
let BINDING = { at: 0, on: true, waitMs: TOKEN_PEER_WAIT_MS_DEFAULT };
function readBinding(): typeof BINDING {
  if (Date.now() - BINDING.at < 5_000) return BINDING;
  let on = true;
  let waitMs = TOKEN_PEER_WAIT_MS_DEFAULT;
  try {
    const a = readAgentsConfig();
    on = a.tokenBinding !== false;
    waitMs = a.tokenPeerWaitMs ?? TOKEN_PEER_WAIT_MS_DEFAULT;
  } catch {
    on = true;
  }
  BINDING = { at: Date.now(), on, waitMs };
  return BINDING;
}
function tokenBindingOn(): boolean {
  return readBinding().on;
}
function agentPeerWaitMs(req: http.IncomingMessage): number | null {
  return agentPeerWait(req, readBinding());
}
const GUARD: GuardContext = {
  port: PORT,
  loopbackNames: loopbackNames(),
  edgeHosts: denEdgeHosts,
  lanHosts: () => LAN_HOSTS,
  verifyBearer: (token, req) => {
    if (token.startsWith(ACTOR_TOKEN_PREFIX)) {
      const rec = checkActorToken(getStateDir(), token);
      if (rec === "revoked") return "revoked";
      if (rec && tokenBindingOn()) {
        const root = rec.session.id
          ? sessionPid(getStateDir(), rec.session.id)
          : null;
        const from = tokenCaller(req, root);
        if (from !== "ok") {
          const why = from === "unknown" ? callerMiss(req) : null;
          recordAction(
            null,
            refusalAction({
              actor: rec.actor,
              from,
              caller: callerPid(req),
              root,
              method: req.method ?? "GET",
              path: new URL(req.url ?? "/", "http://x").pathname,
              why,
            }),
            rec.actor,
          );
          return "elsewhere";
        }
      }
      return rec
        ? {
            kind: "agent",
            actor: rec.actor,
            workspace: rec.workspace,
            grants: rec.grants,
            session: rec.session,
          }
        : null;
    }
    const secret = webSecret.current();
    return secret ? verifyPersonToken(token, secret) : null;
  },
  verifyRunner: (token) => {
    const c = RunnerTokens.at(getStateDir()).check(token);
    return c.ok
      ? { id: c.runner.id, name: c.runner.name }
      : c.code === "token_revoked"
        ? "revoked"
        : null;
  },
  session: (req, via) => {
    const s = browserSession(webSessions, req, PORT, httpsOf(req, via));
    if (s?.via === "fixture" && !fixtureSessionStands(s)) {
      try {
        webSessions.end(s.key);
      } catch {
        /* empty */
      }
      return null;
    }
    if (s?.via === "agent-view") {
      if (!agentViewStands(s)) {
        try {
          webSessions.end(s.key);
        } catch {
          /* empty */
        }
        closeSessionSockets([s.key]);
        return null;
      }
      if (via !== "loopback") return null;
    }
    return s ? { ...s, secure: s.secure === true } : null;
  },
  loopbackSessions: () => !NAMED.works(),
  peerIsLoopback: (req) => isLoopbackAddress(req.socket?.remoteAddress),
  peerIsEdge,
  localNet: currentLocalNet,
  exposed: !isLoopbackBind(BIND_HOST) && !isDockerBridgeAddress(BIND_HOST),
  edgeUnattested: WEB_AUTH.edgeUnattested,
  edgeProved: (req) => EDGE_PROVED(req),
  edgeStarting: () => EDGE_TRUST.starting,
  testBed: () => testInstallNow(),
  personTokenFrom: (req) =>
    personTokenFrom(req, getStateDir(), EDGE_PROVED(req)),
};

function reportOrSignin(signin: Decide): Decide {
  return (purpose, identity, ctx) =>
    purpose === "report" ? decideReport(ctx) : signin(purpose, identity, ctx);
}
const GITHUB_CLIENT_ID = githubClientId(WEB_AUTH.githubClientId);
const GITHUB = githubEndpoints();
const REPORT_SHOT_HUB = reportShotHub({
  hub: async () => (await import("./hub-sync-service.js")).hubAndToken(),
  maxBytes: () => shotLimits(readUserConfig()).hubBytes,
  timeoutMs: () => shotLimits(readUserConfig()).hubTimeoutMs,
});
const DEVICE_FLOWS = new DeviceFlows({
  client: githubDeviceClient(GITHUB),
  clientId: () => GITHUB_CLIENT_ID,
  decide: reportOrSignin(
    decideFlow(
      getStateDir,
      (l) => serverLog(l, "lifecycle"),
      () => claimRulesNow(),
    ),
  ),
  minIntervalMs: GITHUB.fake ? 50 : 1000,
  onExpiringToken: noteExpiringToken,
  perClient: () => webAuthNow().pairRequestsPerMinute,
});

let GITHUB_TOKENS_EXPIRE = false;
function noteExpiringToken(): void {
  if (GITHUB_TOKENS_EXPIRE) return;
  GITHUB_TOKENS_EXPIRE = true;
  const line = `  ⚠ ${expiringTokenWarning()}`;
  pushLog("warn", line);
  if (!outputLost()) process.stderr.write(line + "\n");
}

const PAIRS = new PairRequests({
  onEvent: (e) =>
    void recordAction(null, {
      verb: SIGNIN_REQUEST_VERB,
      detail: pairEventDetail(e),
    }),
  unseenMs: pairUnseenMs(),
  perClient: () => webAuthNow().pairRequestsPerMinute,
  maxAttempts: () => webAuthNow().approveAttempts,
  windowMs: () => webAuthNow().approveWindowSeconds * 1000,
});

let CLI_PREFIX: string | null = null;
function printedCli(): string {
  CLI_PREFIX ??= cliPrefix(product().cli, getDistRoot(), getEngineRoot());
  return CLI_PREFIX;
}

const issueWriteLimit = new IssueWriteLimit();

async function repoVisibilityFor(
  repo: string,
  maxAgeMs: number,
): Promise<"public" | "private" | "internal" | null> {
  const fb = reportRouteDeps().settings();
  const vis = await repoVisibilities(getStateDir(), [repo], {
    gh: (a) => runGh(a),
    anon: GITHUB.fake ? undefined : publicRepoVisibility(GITHUB.api),
    ttlMs: maxAgeMs,
    timeoutMs: fb.visibilityTimeoutSeconds * 1000,
    retryMs: fb.visibilityRetrySeconds * 1000,
  });
  return vis[repo] ?? null;
}

async function reportWordsCheck(
  repo: string,
  texts: FiledText[],
): Promise<{ error: string; hits: FiledHit[] } | null> {
  let patterns: RegExp[];
  try {
    patterns = orgPatterns();
  } catch {
    return {
      error: "the names list can't be read; nothing was sent",
      hits: [],
    };
  }
  if (!patterns.length) return null;
  let minutes: number = ISSUE_WRITES_VISIBILITY_MINUTES.default;
  try {
    minutes = issueWriteSettings(
      () => readUserConfig(),
      () => readDenConfig(),
    ).visibilityMinutes;
  } catch {
    /* empty */
  }
  const vis = await repoVisibilityFor(repo, minutes * 60_000);
  if (!needsFiledCheck(vis)) return null;
  const hits = filedTextHits(texts, patterns, repo);
  return hits.length ? { error: filedTextRefusal(hits), hits } : null;
}

function reportMaskListed(text: string): string {
  try {
    return orgMask(text, orgPatterns());
  } catch {
    return text;
  }
}

function issueWriteDeps(req: http.IncomingMessage): IssueWriteDeps {
  return {
    agentOf: (id) => {
      const rec = readAgentRecord(getStateDir(), id);
      if (!rec) return null;
      let role: string | undefined;
      try {
        role = personaLookup(agentWebDeps())(rec)?.role;
      } catch {
        role = undefined;
      }
      return {
        name: rec.displayName || rec.persona || id,
        ...(role ? { role } : {}),
      };
    },
    projectExists: (p) =>
      Object.hasOwn(readWorkspacesFile().workspaces ?? {}, p),
    projectRepos: (p) => {
      const ws = (readWorkspacesFile().workspaces ?? {})[p];
      if (!ws) return [];
      const names = new Set<string>([
        ...Object.keys(ws.services ?? {}).map((a) => a.split("/")[0]),
        ...Object.keys(ws.repos ?? {}),
      ]);
      const catalog = readCatalog();
      const out: string[] = [];
      for (const n of names)
        try {
          out.push(resolveRepoGhSlug(n, catalog, () => githubOrgFor(p)));
        } catch {
          /* empty */
        }
      return out.sort();
    },
    settings: () =>
      issueWriteSettings(
        () => readUserConfig(),
        () => readDenConfig(),
      ),
    limit: issueWriteLimit,
    gh: runGh,
    installLabel: () => defaultInstallLabel(),
    ownNames: () =>
      installOwnNames({
        label: defaultInstallLabel(),
        host: os.hostname(),
        projects: Object.keys(readWorkspacesFile().workspaces ?? {}),
        git: gitUser(),
      }),
    namePatterns: () => orgPatterns(),
    visibility: repoVisibilityFor,
    audit: (e) => {
      try {
        recordAction(
          auditActorOf(req),
          {
            verb: "issue_write",
            detail: `${e.project ? `project ${e.project}: ` : ""}${e.summary}`,
            ...(e.refused ? { outcome: "refused" as const } : {}),
            ...(e.reason ? { reason: e.reason } : {}),
          },
          principalOf(req),
        );
      } catch {
        /* empty */
      }
    },
  };
}

function machineName(): string {
  let set: string | undefined;
  try {
    set = readWebAuthConfig(getDistRoot(), product().configFile).machineName;
  } catch {
    set = WEB_AUTH.machineName;
  }
  return machineLabel(set, os.hostname());
}

function machineNameSetting(user: {
  web?: Record<string, unknown>;
}): string | null {
  try {
    return parseMachineName(user.web?.machine_name);
  } catch {
    return null;
  }
}

function agentGitText(
  user: { agents?: unknown },
  key: "name" | "email",
): string | null {
  const git = (user.agents as { git?: Record<string, unknown> } | undefined)
    ?.git;
  const v = git?.[key];
  return typeof v === "string" ? v : null;
}

function sshUserNow(): string {
  let set: string | undefined;
  try {
    set = readWebAuthConfig(getDistRoot(), product().configFile).sshUser;
  } catch {
    set = WEB_AUTH.sshUser;
  }
  let osUser = "";
  try {
    osUser = os.userInfo().username;
  } catch {
    /* empty */
  }
  return sshUser(set, osUser);
}

const LIVE_RUNS = new Set<string>();

function sshTargetOf(req: http.IncomingMessage): string {
  return sshTarget(req.headers.host, os.hostname());
}

const SESSION_SOCKETS = new Map<string, Set<net.Socket>>();
function trackSessionSocket(key: string, socket: net.Socket): void {
  const set = SESSION_SOCKETS.get(key) ?? new Set<net.Socket>();
  set.add(socket);
  SESSION_SOCKETS.set(key, set);
  socket.once("close", () => {
    set.delete(socket);
    if (set.size === 0) SESSION_SOCKETS.delete(key);
  });
}
function closeSessionSockets(keys: Iterable<string>): void {
  for (const k of keys) {
    for (const sock of SESSION_SOCKETS.get(k) ?? []) sock.destroy();
    SESSION_SOCKETS.delete(k);
  }
}

function sessionsLockWait(): number {
  try {
    return webAuthNow().sessionsLockWaitMs;
  } catch {
    return SESSIONS_LOCK_WAIT_MS;
  }
}

function startSession(
  req: http.IncomingMessage,
  via: SessionVia,
  login?: string,
  name?: string,
  fixtureKey?: string,
  view?: { agent: string; workspace: string },
): { cookie: string; approveKey: string } {
  const g = checkRequest(req, GUARD, product().cli, product().title);
  const named = g.ok ? g.via : null;
  const secure = httpsOf(req, named);
  if (via !== "fixture" && via !== "agent-view") FIRST_RUN.mark();
  const { id, approveKey } = webSessions.create({
    userAgent: req.headers["user-agent"],
    host: req.headers.host,
    ...(named ? { reach: named } : {}),
    secure,
    via,
    ...(fixtureKey ? { fixtureKey } : {}),
    ...(view ? { agent: view.agent, agentWorkspace: view.workspace } : {}),
    ...(g.ok && g.client ? { client: g.client } : {}),
    ...(login ? { login } : {}),
    ...(login && name ? { name } : {}),
  });
  return {
    cookie: sessionCookieFor(
      PORT,
      via,
      id,
      secure,
      webAuthNow().agentViewMinutes,
    ),
    approveKey,
  };
}

function ownerIdentity(): {
  login: string;
  name?: string;
  role: "owner";
} | null {
  const linked = readWebOwner(getStateDir());
  if (linked)
    return {
      login: linked.login,
      ...(linked.name ? { name: linked.name } : {}),
      role: "owner",
    };
  const w = webAuthNow();
  if (!w.ownerGithub) return null;
  return {
    login: w.ownerGithub,
    ...(w.ownerGithubName ? { name: w.ownerGithubName } : {}),
    role: "owner",
  };
}

function githubSessionName(rec: {
  login?: string;
  name?: string;
}): string | undefined {
  if (rec.name) return rec.name;
  const owner = readWebOwner(getStateDir());
  return owner?.name &&
    rec.login &&
    owner.login.toLowerCase() === rec.login.toLowerCase()
    ? owner.name
    : undefined;
}

function localIdentity(): { kind: "local"; owner?: object } {
  const owner = ownerIdentity();
  return { kind: "local", ...(owner ? { owner } : {}) };
}

function denEdgeRoutes(): { host: string; url: string }[] {
  try {
    return webRouteHosts(readEdgeConfig(), new Set([PORT, readWebPortSafe()]));
  } catch {
    return [];
  }
}

function githubSignin():
  | { state: "no_client_id" | "no_owner" }
  | { state: "ready"; ownerLogin: string }
  | {
      state: "claim";
      org?: string;
      ownerGithub?: string;
      attest?: string;
      message: string;
    } {
  if (!GITHUB_CLIENT_ID) return { state: "no_client_id" };
  const owner = readWebOwner(getStateDir());
  if (owner) return { state: "ready", ownerLogin: owner.login };
  const r = claimRulesNow();
  if (!r.allowedGithubOrg && !r.ownerGithub) return { state: "no_owner" };
  return {
    state: "claim",
    ...(r.allowedGithubOrg
      ? {
          org: r.allowedGithubOrg,
          attest: `${localhostOrigin(PORT)}/attest`,
        }
      : {}),
    ...(r.ownerGithub ? { ownerGithub: r.ownerGithub } : {}),
    message: unclaimedSigninReason(null, r),
  };
}

let EDGE_EXPOSED: string | null = null;
function checkEdgeExposure(): void {
  let container: string | null = null;
  try {
    const cfg = readEdgeConfig();
    container = cfg.ports ? edgeNames(cfg.org).container : null;
  } catch {
    return;
  }
  const hosts = denEdgeHosts();
  if (hosts.length === 0) return;
  void edgeExposure(hosts, container)
    .then((why) => {
      if (!why) return;
      if (WEB_AUTH.edgeUnattested !== "local") {
        pushLog("info", `  ℹ ${EDGE_SIGNIN_NOTE} (${why})`);
        return;
      }
      EDGE_EXPOSED = why;
      const line = `  ⚠ ${edgeExposedMessage(WEB_AUTH.edgeUnattested)} (${why})`;
      pushLog("warn", line);
      if (!outputLost()) process.stderr.write(line + "\n");
    })
    .catch(() => undefined);
}

function sessionSetCookie(id: string, secure: boolean): string {
  return sessionCookieLine(PORT, id, secure);
}

const SIGNIN_PAGES = new Set(["/auth", "/signin"]);
const SIGNIN_APIS = /^\/api\/(?:github\/signin|signin\/code)(?:\/|$)/;
function sendToNamedAddress(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  guard: GuardResult,
): boolean {
  if (!guard.ok) return false;
  if (isAgentViewLink(url)) return false;
  const method = (req.method ?? "GET").toUpperCase();
  const get = method === "GET" || method === "HEAD";
  const page =
    (url.pathname === "/auth" && (get || method === "POST")) ||
    (SIGNIN_PAGES.has(url.pathname) && get) ||
    (url.pathname === "/attest" && get && !url.searchParams.has("hop"));
  if (!page && !SIGNIN_APIS.test(url.pathname)) return false;
  const there =
    NAMED.address() ??
    (SIGNIN_PAGES.has(url.pathname) &&
    get &&
    guard.via === "loopback" &&
    !guard.beyond
      ? LOCAL_NAMED.address()
      : null);
  if (!there || onTheAddress(req, there)) return false;
  if (page) {
    res.writeHead(303, {
      Location: `${there}${url.pathname}${url.search}`,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    });
    res.end();
    return true;
  }
  sendJson(
    res,
    {
      ok: false,
      code: "signin_elsewhere",
      error: `Sign in at ${there}: ${product().title} keeps the sign-in on its own address.`,
      address: there,
    },
    403,
  );
  return true;
}

function sendSignedOut(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  opts: {
    pathname: string;
    search: string;
    scope: "terminal" | "agents" | "den";
    expired?: boolean;
    pair?: { id: string; code: string; expiresAt: string; expiresIn: number };
    pairLead?: string;
    confirm?: boolean;
    lead?: string;
    requestId: string;
    message: string;
  },
): void {
  const host = String(req.headers.host ?? "").toLowerCase();
  const toLocal = nonCanonicalLoopback(req, GUARD.loopbackNames);
  const via = GUARD.edgeHosts().includes(host.replace(/:\d+$/, ""))
    ? "edge"
    : "other";
  const origin = `${httpsOf(req, via === "edge" ? "edge" : null) ? "https" : "http"}://${host}`;
  const bin = printedCli();
  const loginArgs =
    toLocal || host === `localhost:${PORT}` ? [] : ["--origin", origin];
  const there = NAMED.address();
  const cmd = there
    ? cliCommand(bin, "web", "login", "--origin", there)
    : cliCommand(bin, "web", "login", ...loginArgs);
  const local =
    host === `localhost:${PORT}` &&
    isLoopbackAddress(req.socket?.remoteAddress);
  const ssh = sshTargetOf(req);
  const user = sshUserNow();
  const gh = githubSignin();
  const g = checkRequest(req, GUARD, product().cli, product().title);
  const remote = g.beyond ?? !isLoopbackAddress(req.socket?.remoteAddress);
  const methods = signinMethods({
    github: gh,
    signedInBrowser: personBrowserSignedIn(),
    remote,
    firstRun: !FIRST_RUN.done(),
    terminal: cmd,
    restart: cliCommand(bin, "web", "restart"),
  });
  res.setHeader("Cache-Control", "no-store");
  sendErrorPage(req, res, {
    status: 401,
    code: "signin_required",
    path: opts.pathname,
    message: opts.message,
    requestId: opts.requestId,
    signin: {
      scope: opts.scope,
      name: product().title,
      cmd,
      ...(there && !onTheAddress(req, there) ? { address: there } : {}),
      ...adoptOffer(req),
      ...(local ? { local: true, up: cliCommand(bin, "web", "up") } : {}),
      machine: machineName(),
      ssh: {
        target: ssh,
        user,
        name: !isIpLiteral(ssh),
        login: sshCommand(sshLogin(ssh, user), cmd),
      },
      github: {
        state: gh.state,
        owner: cliCommand(bin, "web", "owner", "link"),
        ...(gh.state === "ready" ? { ownerLogin: gh.ownerLogin } : {}),
        learnMore: GITHUB_SIGNIN_DOCS,
        ...(GITHUB_CLIENT_ID
          ? gh.state === "no_owner"
            ? { message: noRuleMessage(claimRulesNow()) }
            : gh.state === "claim"
              ? {
                  message: gh.message,
                  ...(gh.org ? { org: gh.org } : {}),
                  ...(gh.ownerGithub ? { ownerGithub: gh.ownerGithub } : {}),
                  ...(gh.attest ? { attest: gh.attest } : {}),
                }
              : {}
          : { message: noClientIdMessage(product().cli) }),
      },
      methods,
      ...(opts.expired ? { expired: true } : {}),
      ...(opts.pair ? { pair: opts.pair } : {}),
      ...(opts.pairLead ? { pairLead: opts.pairLead } : {}),
      ...(opts.confirm ? { confirm: true } : {}),
      ...(opts.lead ? { lead: opts.lead } : {}),
      ...(opts.pair ? { message: opts.message } : {}),
      ...(toLocal && !opts.expired && !there && !opts.pair
        ? {
            localhost: `${localhostOrigin(PORT)}${opts.pathname}${opts.search}`,
          }
        : {}),
    },
  });
}

const PUBLIC_ASSET_EXTS = new Set([
  ".js",
  ".css",
  ".ico",
  ".png",
  ".svg",
  ".webp",
  ".woff",
  ".woff2",
]);
function isPublicAsset(req: http.IncomingMessage, pathname: string): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  if (/^\/(api|reports?|requests)(\/|$)/.test(pathname)) return false;
  return PUBLIC_ASSET_EXTS.has(path.extname(pathname).toLowerCase());
}

function auditGuardRefusal(
  req: http.IncomingMessage,
  pathname: string,
  g: Extract<GuardResult, { ok: false }>,
): void {
  if (
    g.code !== "agent_forbidden" &&
    g.code !== "csrf" &&
    g.code !== "test_person_refused" &&
    g.code !== "not_test_bed"
  )
    return;
  if (g.principal) setPrincipal(req, g.principal);
  const method = (req.method ?? "GET").toUpperCase();
  try {
    recordAction(
      auditActorOf(req),
      {
        verb: /^\/api\/sessions\/[^/]+\/uploads$/.test(pathname)
          ? "upload"
          : "request",
        detail: `${method} ${pathname.slice(0, 300)}`,
        outcome: "refused",
        reason: g.code,
      },
      principalOf(req),
    );
  } catch {
    /* empty */
  }
}

function sendGuardRefusal(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  refusal: Extract<GuardResult, { ok: false }>,
  requestId: string,
  search = "",
): void {
  if (refusal.code === "edge_starting") res.setHeader("Retry-After", "1");
  if (
    pathname === "/api" ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/requests/")
  )
    return sendJson(
      res,
      {
        ok: false,
        error: refusal.error,
        code: refusal.code,
        ...(refusal.scope ? { scope: refusal.scope } : {}),
        requestId,
      },
      refusal.status,
    );
  if (refusal.code === "signin_required" && wantsHtmlPage(req, pathname))
    return sendSignedOut(req, res, {
      pathname,
      search: searchWithoutCsrf(search),
      scope: refusal.scope ?? "den",
      requestId,
      message: refusal.error,
    });
  if (wantsHtmlPage(req, pathname))
    return sendErrorPage(req, res, {
      status: refusal.status,
      path: pathname,
      message: refusal.error,
      code: refusal.code,
      requestId,
    });
  res.writeHead(refusal.status, { "Content-Type": "text/plain" });
  res.end(`${refusal.error} (${refusal.code}, request id ${requestId})`);
}

async function personCallerRefused(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  guard: GuardResult,
  pathname: string,
): Promise<boolean> {
  if (guard.ok && guard.principal?.kind === "person-browser") return false;
  const why = await personCallerWhy(req);
  if (!why) return false;
  recordAction(
    auditActorOf(req),
    {
      verb: "person-grant",
      detail: pathname,
      outcome: "refused" as const,
      reason: "person_only",
    },
    principalOf(req),
  );
  sendJson(res, { ok: false, code: "person_only", error: why }, 403);
  return true;
}

async function personCallerWhy(
  req: http.IncomingMessage,
): Promise<string | null> {
  await peerSettled(req, readBinding().waitMs);
  return personCallerRefusal({
    loopback: isLoopbackAddress(req.socket?.remoteAddress),
    forwarded: forwardedRequest(req, GUARD),
    line: callerLine(req),
    roots: sessionRootPids(getStateDir()),
    den: denPidsNow(getStateDir()),
  });
}

async function personHere(req: http.IncomingMessage): Promise<boolean> {
  return (await personCallerWhy(req)) === null;
}

function sendPairing(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  requestId: string,
  lead: { key: string; message: string },
  link?: { nonce: string; startedAt?: number },
  spend?: { spend: () => boolean; gone: () => void },
): void {
  const g = checkRequest(req, GUARD, product().cli, product().title);
  const client = g.ok ? g.client : undefined;
  const r = PAIRS.tryCreate({
    userAgent: req.headers["user-agent"],
    client,
    host: denAddressOf(req),
    ...(link ? { link: link.nonce, linkAt: link.startedAt } : {}),
  });
  if (r.ok && client)
    void meshNameOf(client).then((n) => {
      if (n) PAIRS.setClientName(r.ref, n);
    });
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  if (!r.ok)
    return sendSignedOut(req, res, {
      pathname: "/auth",
      search: "",
      scope: "den",
      requestId,
      lead:
        r.error === "rate_limited"
          ? "err.signin.tooManyRequests"
          : "err.signin.tooManyWaiting",
      message: CREATE_REFUSED[r.error].error,
    });
  if (spend && !spend.spend()) {
    PAIRS.withdraw(r.id);
    return spend.gone();
  }
  if (link)
    LOGIN_WAITS.pairing(link.nonce, r.expiresAt, {
      device: deviceName(req.headers["user-agent"]),
      ...(client ? { client } : {}),
    });
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  return sendSignedOut(req, res, {
    pathname: "/auth",
    search: "",
    scope: "den",
    requestId,
    message: lead.message,
    pair: {
      id: r.id,
      code: r.code,
      expiresAt: new Date(r.expiresAt).toISOString(),
      expiresIn: Math.max(0, r.expiresAt - Date.now()),
    },
    pairLead: lead.key,
  });
}

function pairLinkLead(): { key: string; message: string } {
  return {
    key: "err.signin.pairLinkLead",
    message:
      "To let this browser in, approve it from a browser that is already signed in: open Settings › Access there and approve the code below.",
  };
}

function sendFirstRunHere(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  requestId: string,
): void {
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  return sendSignedOut(req, res, {
    pathname: "/auth",
    search: "",
    scope: "den",
    requestId,
    lead: "err.signin.firstRunHere",
    message: `${product().title} isn't set up yet: finish its first sign-in on ${machineName()} itself, with the setup link or \`${product().cli} web login\` run in your own terminal there.`,
  });
}

async function handleAuth(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  requestId: string,
): Promise<void> {
  if (url.searchParams.has("claim"))
    return handleClaim(req, res, url, requestId);
  if (url.searchParams.has(FIXTURE_LINK_PARAM))
    return handleFixtureAuth(req, res, url, requestId);
  if (url.searchParams.has(AGENT_VIEW_LINK_PARAM))
    return handleAgentViewAuth(req, res, url, requestId);
  const method = (req.method ?? "GET").toUpperCase();
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  if (method === "HEAD") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end();
    return;
  }
  const secret = webSecret.current();
  const c = url.searchParams.get("c") ?? "";
  const nonce = loginCodeNonce(c);
  const pending = nonce ? LOGIN_WAITS.forNonce(nonce) : null;
  const check = secret
    ? checkLoginCode(c, secret, pending?.openedAt ?? Date.now())
    : null;
  if (method === "POST")
    return confirmFirstRunLink(req, res, url, check, requestId);
  const gone = () =>
    sendSignedOut(req, res, {
      pathname: "/auth",
      search: "",
      scope: "den",
      expired: true,
      requestId,
      message: `That sign-in link expired or was used. Run \`${product().cli} web login\` for a new one.`,
    });
  if (!check?.ok) return gone();
  const wait = LOGIN_WAITS.forNonce(check.nonce);
  if (wait && wait.state !== "waiting" && wait.state !== "opened")
    return gone();
  const meta = (g: GuardResult) => ({
    device: deviceName(req.headers["user-agent"]),
    ...(g.ok && g.client ? { client: g.client } : {}),
  });
  const already = checkRequest(req, GUARD, product().cli, product().title);
  if (already.ok && already.session) {
    if (!webSessions.consumeCode(check.nonce, check.expiresAt)) return gone();
    if (wait) LOGIN_WAITS.used(check.nonce, meta(already));
    res.writeHead(303, { Location: safeNext(url.searchParams.get("next")) });
    res.end();
    return;
  }
  if (!FIRST_RUN.done()) {
    const here = await personHere(req);
    if (sendToNamedAddress(req, res, url, already)) return;
    if (!here) {
      if (wait?.confirmable) {
        LOGIN_WAITS.open(check.nonce);
        return sendSignedOut(req, res, {
          pathname: "/auth",
          search: "",
          scope: "den",
          confirm: true,
          requestId,
          message: "Enter the code `web login` printed.",
        });
      }
      return sendFirstRunHere(req, res, requestId);
    }
  } else if (sendToNamedAddress(req, res, url, already)) return;
  const spendLink = () => webSessions.consumeCode(check.nonce, check.expiresAt);
  if (FIRST_RUN.done())
    return sendPairing(
      req,
      res,
      requestId,
      pairLinkLead(),
      wait ? { nonce: check.nonce, startedAt: wait.startedAt } : undefined,
      { spend: spendLink, gone },
    );
  if (!spendLink()) return gone();
  if (wait) LOGIN_WAITS.used(check.nonce, meta(already));
  const s = startSession(req, "link");
  res.writeHead(303, {
    Location: withApproveKey(
      safeNext(url.searchParams.get("next")),
      s.approveKey,
    ),
    "Set-Cookie": s.cookie,
  });
  res.end();
}

async function confirmFirstRunLink(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  check: ReturnType<typeof checkLoginCode> | null,
  requestId: string,
): Promise<void> {
  void requestId;
  const gone = (error?: string) =>
    sendJson(
      res,
      {
        ok: false,
        code: "expired",
        error:
          error ??
          `This link no longer works. On ${machineName()}, run web login again for a new one.`,
      },
      410,
    );
  let body: { code?: unknown } = {};
  try {
    body = (JSON.parse((await readBody(req)) || "{}") ?? {}) as typeof body;
    if (typeof body !== "object" || Array.isArray(body)) throw new Error();
  } catch {
    return sendJson(
      res,
      {
        ok: false,
        code: "bad_request",
        error: "the body must be JSON: { code }",
      },
      400,
    );
  }
  if (!check?.ok) return gone();
  if (FIRST_RUN.done())
    return gone(
      `${product().title} is already set up: open the link again, and a browser that is signed in approves this one.`,
    );
  const r = LOGIN_WAITS.confirm(check.nonce, String(body.code ?? ""));
  if (!r.ok) {
    if (r.error === "expired") return gone();
    return sendJson(
      res,
      r.error === "wrong"
        ? {
            ok: false,
            code: "wrong_code",
            left: r.left,
            error:
              "That code isn't right. Check what web login printed and try again.",
          }
        : r.error === "rate_limited"
          ? {
              ok: false,
              code: "rate_limited",
              error: "Too many wrong codes. Wait a minute and try again.",
            }
          : {
              ok: false,
              code: "refused",
              error: `Too many wrong codes: this link no longer works. On ${machineName()}, run web login again.`,
            },
      r.error === "wrong" ? 401 : r.error === "rate_limited" ? 429 : 410,
    );
  }
  const there = NAMED.address();
  if (there && !onTheAddress(req, there))
    return sendJson(
      res,
      {
        ok: false,
        code: "signin_elsewhere",
        error: `Sign in at ${there}: ${product().title} keeps the sign-in on its own address.`,
        address: there,
      },
      403,
    );
  if (!webSessions.consumeCode(check.nonce, check.expiresAt)) return gone();
  if (FIRST_RUN.done())
    return gone(
      `${product().title} is already set up: run web login again, and a browser that is signed in approves this one.`,
    );
  const g = checkRequest(req, GUARD, product().cli, product().title);
  LOGIN_WAITS.used(check.nonce, {
    device: deviceName(req.headers["user-agent"]),
    ...(g.ok && g.client ? { client: g.client } : {}),
  });
  const s = startSession(req, "link");
  res.setHeader("Set-Cookie", s.cookie);
  res.setHeader("Cache-Control", "no-store");
  return sendJson(res, {
    ok: true,
    next: safeNext(url.searchParams.get("next")),
    approveKey: s.approveKey,
  });
}

const TEST_INSTALL_LAUNCH_FLAG = takeTestInstallLaunchFlag(getProfile());

const TEST_RESOLVE = (() => {
  const name = envName(getProfile(), TEST_RESOLVE_ENV_KEY);
  const raw = takeTestResolveLaunch(getProfile());
  if (raw === undefined || raw.trim() === "") return null;
  const parsed = parseTestResolve(raw);
  if (!parsed.ok) return { name, ignored: parsed.error };
  if (!TEST_INSTALL_LAUNCH_FLAG)
    return { name, ignored: "this install wasn't started as a test install" };
  return { name, map: parsed.map };
})();

const FIXTURE_SETUP_SECRET = (() => {
  const v = readEnv(getProfile(), FIXTURE_SETUP_SECRET_ENV_KEY);
  delete process.env[envName(getProfile(), FIXTURE_SETUP_SECRET_ENV_KEY)];
  return new SetupSecret(v, getStateDir());
})();

const TEST_ANNOUNCE_FLAG = (() => {
  const on = readEnv(getProfile(), TEST_ANNOUNCE_ENV_KEY) === "1";
  delete process.env[envName(getProfile(), TEST_ANNOUNCE_ENV_KEY)];
  return on;
})();

function realOrResolved(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

function testInstallNow(except?: string): boolean {
  let mark = false;
  try {
    mark = webAuthNow().testInstall;
  } catch {
    mark = false;
  }
  const stateDir = getStateDir();
  return testInstallBinding({
    mark,
    launchFlag: TEST_INSTALL_LAUNCH_FLAG,
    defaultStateDir:
      realOrResolved(stateDir) === realOrResolved(getProfile().stateDir),
    owned:
      !!readWebOwner(stateDir) ||
      webSessions.list().some(
        (s) =>
          s.via === "github" ||
          s.via === "claim" ||
          ((s.via === "link" || s.via === "code" || s.via === undefined) &&
            !s.testOperator &&
            s.key !== except),
      ),
  }).ok;
}
setFixtureTestInstall(() => testInstallNow());

if (TEST_RESOLVE && "map" in TEST_RESOLVE && TEST_RESOLVE.map) {
  setTestResolve(testResolver(TEST_RESOLVE.map, () => testInstallNow()));
  writeTestResolveState(getStateDir(), {
    state: "used",
    names: [...TEST_RESOLVE.map.keys()],
  });
} else if (TEST_RESOLVE && "ignored" in TEST_RESOLVE && TEST_RESOLVE.ignored) {
  serverLog(
    `  ${testResolveIgnored(TEST_RESOLVE.name, TEST_RESOLVE.ignored)}`,
    "lifecycle",
  );
  writeTestResolveState(getStateDir(), {
    state: "ignored",
    env: TEST_RESOLVE.name,
    why: TEST_RESOLVE.ignored,
  });
} else writeTestResolveState(getStateDir(), null);

function stateFolderOwnDeps(): StateFolderOwnDeps {
  return {
    shared: () => stateDirShared(getStateDir(), getDistRoot()),
    give: () => giveOwnStateDir(getDistRoot(), getStateDir()),
    carryOn: (dir, hub) => writeConnectNext(dir, hub),
    restart: async (reason, asked) =>
      (await approvalDeps().actions.den_restart.run({ reason }, asked)) as {
        ok: boolean;
        restarting?: boolean;
        error?: string;
      },
  };
}

function fixtureKeyNow(): Buffer | null {
  return verifiedFixtureKey(getStateDir(), webSecret.current());
}

try {
  const { dropped } = registerInstall(registryDir(), {
    stateDir: getStateDir(),
    edgeKeyDirs: edgeKeyDirs(getDistRoot()),
  });
  if (dropped.length)
    serverLog(
      `  ⚠ install registry: left out edge folders it can't name exactly: ${dropped.join(", ")}`,
      "warn",
    );
} catch (e) {
  serverLog(`  ⚠ install registry: ${(e as Error).message}`, "warn");
}
for (const w of startupFolderWarnings()) serverLog(`  ⚠ ${w}`, "warn");

let ANNOUNCED = false;
function syncTestAnnouncement(): void {
  const want = TEST_ANNOUNCE_FLAG && testInstallNow() && !fixtureKeyNow();
  try {
    if (want)
      announceTestInstall(announceDir(), {
        stateDir: getStateDir(),
        port: PORT,
        pid: process.pid,
      });
    else if (ANNOUNCED) unannounceTestInstall(announceDir(), getStateDir());
    ANNOUNCED = want;
  } catch (e) {
    serverLog(`  ⚠ test install announcement: ${(e as Error).message}`, "warn");
  }
}
if (TEST_ANNOUNCE_FLAG) {
  setInterval(syncTestAnnouncement, 30_000).unref();
  process.on("exit", () => {
    if (ANNOUNCED) unannounceTestInstall(announceDir(), getStateDir());
  });
}

function operatorInstallNow(): boolean {
  return (
    isLoopbackBind(BIND_HOST) &&
    testInstallNow() &&
    verifiedCreationRecord(getStateDir(), webSecret.current())
  );
}

function sealNewTestInstall(): void {
  if (!BORN_AS_TEST_INSTALL) return;
  const stateDir = getStateDir();
  const secret = webSecret.current();
  if (!secret || !testInstallNow()) return dropPendingRecord(stateDir);
  writeCreationRecord(stateDir, secret);
  const had = !!fixtureKeyNow();
  const r = had
    ? ({ ok: true } as const)
    : setupFixturePerson(stateDir, {
        testInstall: true,
        agent: false,
        webSecret: secret,
        configFile: product().configFile,
      });
  if (r.ok && !had) writeFixtureMadeBy(stateDir, "creation");
  recordAction(
    null,
    {
      verb: "test-install",
      detail: r.ok
        ? `a new test install: its ${FIXTURE_LABEL} given at creation, and the ${OPERATOR_LABEL}'s acts on loopback`
        : `a new test install: its ${FIXTURE_LABEL} couldn't be made (${r.code})`,
    },
    OPERATOR_PRINCIPAL,
  );
  serverLog(
    `  ${logTimestamp()}  a new test install: ${FIXTURE_LABEL} and ${OPERATOR_LABEL} ready`,
    "lifecycle",
  );
}

function fixtureSessionStands(s: {
  createdAt: number;
  fixtureKey?: string;
}): boolean {
  let minutes: number;
  try {
    minutes = webAuthNow().fixtureSessionMinutes;
  } catch {
    return false;
  }
  const key = fixtureKeyNow();
  return (
    testInstallNow() &&
    !!key &&
    !!s.fixtureKey &&
    s.fixtureKey === fixtureKeyFingerprint(key) &&
    !fixtureSessionExpired(s.createdAt, Date.now(), minutes)
  );
}

function handleFixtureAuth(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  requestId: string,
): void {
  const refuse = (status: number, why: string, msg: string) => {
    recordAction(
      null,
      {
        verb: "signin",
        detail: `${FIXTURE_LABEL} sign-in refused`,
        outcome: "refused",
        reason: why,
      },
      FIXTURE_PRINCIPAL,
    );
    res.writeHead(status, {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    });
    res.end(`${msg} (request id ${requestId})`);
  };
  if (req.method !== "GET")
    return refuse(405, "method", "Open the fixture sign-in link with GET.");
  if (!testInstallNow())
    return refuse(
      403,
      "not_test_install",
      notTestInstallRefusal(product().configFile),
    );
  const secret = fixtureKeyNow();
  const check = secret
    ? checkFixtureCode(url.searchParams.get(FIXTURE_LINK_PARAM) ?? "", secret)
    : null;
  if (!check?.ok || !webSessions.consumeCode(check.nonce, check.expiresAt))
    return refuse(
      401,
      check && !check.ok ? check.reason : secret ? "used" : "no_fixture_person",
      `That ${FIXTURE_LABEL} sign-in link expired, was used, or isn't this install's. Run \`${product().cli} web fixture-login\` for a new one.`,
    );
  const s = startSession(
    req,
    "fixture",
    undefined,
    undefined,
    fixtureKeyFingerprint(secret!),
  );
  recordAction(
    null,
    { verb: "signin", detail: `${FIXTURE_LABEL} signed in (live checks)` },
    FIXTURE_PRINCIPAL,
  );
  serverLog(
    `  ${logTimestamp()}  ${FIXTURE_LABEL} signed in (live checks, a test install)`,
    "lifecycle",
  );
  res.writeHead(303, {
    Location: safeNext(url.searchParams.get("next")),
    "Set-Cookie": s.cookie,
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  });
  res.end();
}


const AGENT_VIEW_CODES = new AgentViewCodes();

function agentViewStands(s: { createdAt: number; agent?: string }): boolean {
  const w = webAuthNow();
  const id = (s.agent ?? "").replace(/^agent:/, "");
  return (
    w.agentView &&
    !!id &&
    !agentViewExpired(s.createdAt, Date.now(), w.agentViewMinutes) &&
    agentTokenLive(getStateDir(), id)
  );
}

function auditAgentView(
  agent: string,
  workspace: string,
  detail: string,
  refused?: string,
): void {
  recordAction(
    {
      kind: "agent",
      client: AGENT_VIEW_CLIENT,
      clientVersion: "-",
      mcpPid: null,
      session: "",
      agent: agent as `agent:${string}`,
      workspace,
    },
    {
      verb: "agent-view",
      detail: detail.slice(0, 200),
      ...(refused ? { outcome: "refused" as const, reason: refused } : {}),
    },
    agent,
  );
}

async function handleAgentViewRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  guard: Extract<GuardResult, { ok: true }>,
): Promise<void> {
  const p = guard.principal;
  if (p?.kind !== "agent")
    return sendJson(
      res,
      {
        ok: false,
        code: "agent_only",
        error:
          "A read-only page view is for an agent running in this Den, with its own token. A person signs in instead.",
      },
      403,
    );
  const refuse = (status: number, code: string, error: string) => {
    auditAgentView(p.actor, p.workspace, "view link refused", code);
    return sendJson(res, { ok: false, code, error }, status);
  };
  if (guard.beyond)
    return refuse(
      403,
      "agent_view_loopback",
      "A read-only page view is made on this machine only, never from another one.",
    );
  const w = webAuthNow();
  if (!w.agentView)
    return refuse(403, "agent_view_off", agentViewOffText(product().cli));
  let body: { next?: unknown } = {};
  try {
    body = (JSON.parse((await readBody(req)) || "{}") ?? {}) as typeof body;
  } catch {
    return send400(res, "the body must be JSON: { next? }");
  }
  const next = safeNext(typeof body.next === "string" ? body.next : "/agents");
  const { code, expiresAt } = AGENT_VIEW_CODES.mint({
    agent: p.actor,
    workspace: p.workspace,
  });
  auditAgentView(p.actor, p.workspace, `view link made for ${next}`);
  return sendJson(res, {
    ok: true,
    url:
      `${localhostOrigin(PORT)}/auth?${AGENT_VIEW_LINK_PARAM}=${encodeURIComponent(code)}` +
      (next === "/" ? "" : `&next=${encodeURIComponent(next)}`),
    expiresAt: new Date(expiresAt).toISOString(),
    linkSeconds: AGENT_VIEW_LINK_TTL_MS / 1000,
    minutes: w.agentViewMinutes,
    note: AGENT_VIEW_LINK_NOTE,
  });
}

function handleAgentViewAuth(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  requestId: string,
): void {
  const refuse = (status: number, why: string, msg: string) => {
    recordAction(null, {
      verb: "agent-view",
      detail: "an agent's view link refused",
      outcome: "refused",
      reason: why,
    });
    res.writeHead(status, {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    });
    res.end(`${msg} (request id ${requestId})`);
  };
  if (req.method !== "GET")
    return refuse(405, "method", "Open the view link with GET.");
  const g = checkRequest(req, GUARD, product().cli, product().title);
  if (!g.ok || g.beyond || g.via !== "loopback")
    return refuse(
      403,
      "agent_view_loopback",
      "An agent's view link opens on this machine only.",
    );
  if (!webAuthNow().agentView)
    return refuse(403, "agent_view_off", agentViewOffText(product().cli));
  const who = AGENT_VIEW_CODES.redeem(
    url.searchParams.get(AGENT_VIEW_LINK_PARAM) ?? "",
  );
  if (!who)
    return refuse(
      401,
      "used",
      "That view link expired, was used, or isn't this install's. Ask page_view for a new one.",
    );
  const s = startSession(
    req,
    "agent-view",
    undefined,
    undefined,
    undefined,
    who,
  );
  auditAgentView(who.agent, who.workspace, "read-only view opened");
  serverLog(
    `  ${logTimestamp()}  ${who.agent} opened a read-only view (${webAuthNow().agentViewMinutes} min)`,
    "lifecycle",
  );
  res.writeHead(303, {
    Location: safeNext(url.searchParams.get("next")),
    "Set-Cookie": s.cookie,
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  });
  res.end();
}

function coachSettingsNow(): CoachSettings {
  try {
    return readAgentsConfig().coach ?? { ...COACH_DEFAULTS };
  } catch {
    return { ...COACH_DEFAULTS };
  }
}

function coachRouteDeps(): CoachRouteDeps {
  return {
    sendJson,
    notAPerson: notAPersonOf,
    settings: coachSettingsNow,
    latest: () => readCoachReport(getStateDir()),
    run: (progress) =>
      runCoach({
        stateDir: getStateDir(),
        settings: coachSettingsNow(),
        ...(progress ? { progress } : {}),
      }),
    audit: (req, e) =>
      void recordAction(auditActorOf(req), e, principalOf(req)),
    findings: (report) => ({
      open: withApplyState(openFindings(getStateDir(), report?.findings ?? [])),
      dismissed: readDismissals(getStateDir()),
    }),
    dismiss: (id, reason) =>
      coachApplyState(id) === "waiting"
        ? {
            ok: false,
            code: "apply_waiting",
            error:
              "This finding's change is waiting for a person's Allow: Deny it in the bell first.",
          }
        : dismissFinding(getStateDir(), id, reason, "person"),
    undismiss: (id) => undismissFinding(getStateDir(), id),
    readBody,
  };
}

function coachProjectExists(ws: string): boolean {
  try {
    return Object.hasOwn(readWorkspacesFile().workspaces ?? {}, ws);
  } catch {
    return false;
  }
}

function coachHeldState(approval: string): ApplyState {
  try {
    return applyStateOf(approvalDeps().queue.get(approval));
  } catch {
    return "failed";
  }
}

function coachHeldView(approval: string): ApplyView {
  try {
    return applyViewOf(
      approvalDeps().queue.get(approval),
      ownerIdentity()?.name,
    );
  } catch {
    return { state: "failed" };
  }
}

function coachApplyState(id: string): ApplyState | null {
  const link = applyLinkOf(getStateDir(), id);
  return link ? coachHeldState(link.approval) : null;
}

function withApplyState<
  T extends { id: string; kind: string; apply?: unknown },
>(open: T[]) {
  const links = readApplyLinks(getStateDir());
  return open.map((raw) => {
    const { apply: _stored, ...rest } = raw;
    const apply = coachApplyFor(raw, coachProjectExists);
    const f = { ...rest, ...(apply ? { apply } : {}) };
    return Object.hasOwn(links, f.id)
      ? {
          ...f,
          applied: {
            ...coachHeldView(links[f.id].approval),
            approval: links[f.id].approval,
            at: links[f.id].at,
          },
        }
      : f;
  });
}

function coachApplyDeps(): CoachApplyDeps {
  return {
    sendJson,
    notAPerson: notAPersonOf,
    readBody,
    audit: (req, e) =>
      void recordAction(auditActorOf(req), e, principalOf(req)),
    openFindings: () =>
      openFindings(
        getStateDir(),
        readCoachReport(getStateDir())?.findings ?? [],
      ),
    linkOf: (id) => applyLinkOf(getStateDir(), id),
    stateOf: coachHeldState,
    ask: (req, body, o) => askHeld(req, approvalDeps(), body, o),
    link: (id, approval, at) => linkApply(getStateDir(), id, approval, at),
    projectExists: coachProjectExists,
    lineOf: (kind) =>
      kind === "subagent_opus"
        ? coachSettingsNow().findings.subagent_opus_pct
        : undefined,
  };
}

async function handleFixturePersonRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const method = (req.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD" && method !== "POST") {
    res.setHeader("Allow", "GET, HEAD, POST");
    return sendJson(res, { ok: false, error: "use GET or POST" }, 405);
  }
  const g = checkRequest(req, GUARD, product().cli, product().title);
  const session = g.ok ? g.session : null;
  const browser =
    g.ok &&
    g.principal?.kind === "person-browser" &&
    !g.principal.fixture &&
    !!session &&
    g.principal.session === session.key &&
    (session.via === undefined || PERSON_VIAS.has(session.via)) &&
    !notAPersonOf(req);
  if (method === "GET" || method === "HEAD") {
    const testInstall = testInstallNow(browser ? session!.key : undefined);
    return sendJson(res, {
      ok: true,
      testInstall,
      ready: testInstall && !!fixtureKeyNow(),
    });
  }
  if (g.ok && !g.principal)
    return sendJson(
      res,
      {
        ok: false,
        code: "signin_required",
        error: "Sign in on this page to set up the test person.",
      },
      401,
    );
  const r = setupFixturePerson(getStateDir(), {
    testInstall: testInstallNow(browser ? session!.key : undefined),
    agent: !browser,
    webSecret: webSecret.current(),
    configFile: product().configFile,
  });
  if (r.ok && browser) webSessions.markTestOperator(session!.key);
  if (r.ok) writeFixtureMadeBy(getStateDir(), "settings");
  syncTestAnnouncement();
  recordAction(
    auditActorOf(req),
    {
      verb: "fixture-person",
      detail: r.ok
        ? `${FIXTURE_LABEL} set up (test install)`
        : `${FIXTURE_LABEL} setup refused`,
      ...(r.ok ? {} : { outcome: "refused" as const, reason: r.code }),
    },
    principalOf(req),
  );
  if (!r.ok)
    return sendJson(res, { ok: false, code: r.code, error: r.error }, 403);
  return sendJson(res, { ok: true, testInstall: true, ready: true });
}

const SETUP_SECRET_BODY_MAX = 4096;

async function handleFixtureSetupSecretRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  if ((req.method ?? "GET").toUpperCase() !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, { ok: false, error: "use POST" }, 405);
  }
  const g = checkRequest(req, GUARD, product().cli, product().title);
  let presented: unknown = undefined;
  let tooBig = false;
  try {
    const raw = await readBodyCapped(req, SETUP_SECRET_BODY_MAX);
    tooBig = raw === null;
    const b = JSON.parse(raw ?? "{}") as { secret?: unknown } | null;
    presented = b?.secret;
  } catch {
    presented = undefined;
  }
  const refuse = (code: string, error: string, status = 403) => {
    recordAction(
      auditActorOf(req),
      {
        verb: "fixture-person",
        detail: `${FIXTURE_LABEL} from the setup secret: refused`,
        outcome: "refused",
        reason: code,
      },
      principalOf(req),
    );
    return sendJson(res, { ok: false, code, error }, status);
  };
  const person =
    g.ok &&
    g.principal?.kind === "person" &&
    !g.principal.testPerson &&
    !notAPersonOf(req);
  if (person && g.beyond)
    return refuse(
      "not_this_machine",
      `The ${FIXTURE_LABEL} is made from the setup value only on this computer, from its own command line; never through the edge or the network.`,
    );
  if (!person)
    return refuse(
      "person_only",
      `Only the person's own command line makes the ${FIXTURE_LABEL} from the setup value: an agent, a claimed agent or the ${FIXTURE_LABEL} itself can't.`,
    );
  if (!testInstallNow())
    return refuse(
      "not_test_install",
      notTestInstallRefusal(product().configFile),
    );
  if (tooBig)
    return refuse(
      "body_too_big",
      `The request is over ${SETUP_SECRET_BODY_MAX} bytes; it sends only {"secret": …}. Nothing was spent.`,
      413,
    );
  const t = FIXTURE_SETUP_SECRET.take(presented);
  presented = undefined;
  if (!t.ok) return refuse(t.code, setupSecretRefusal(t.code, product().cli));
  const r = setupFixturePerson(getStateDir(), {
    testInstall: true,
    agent: false,
    webSecret: webSecret.current(),
    configFile: product().configFile,
  });
  if (!r.ok) return refuse(r.code, r.error);
  writeFixtureMadeBy(getStateDir(), "setup-secret");
  syncTestAnnouncement();
  recordAction(
    auditActorOf(req),
    {
      verb: "fixture-person",
      detail: `${SETUP_SECRET_AUDIT} (${FIXTURE_PRINCIPAL})`,
    },
    principalOf(req),
  );
  serverLog(`  ${logTimestamp()}  ${SETUP_SECRET_AUDIT}`, "lifecycle");
  return sendJson(res, { ok: true, testInstall: true, ready: true });
}

async function handleTestInstallsListRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const m = (req.method ?? "GET").toUpperCase();
  if (m !== "GET" && m !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return sendJson(res, { ok: false, error: "use GET" }, 405);
  }
  const g = checkRequest(req, GUARD, product().cli, product().title);
  const access = testInstallsListAccess(
    g.ok ? g.principal : undefined,
    notAPersonOf(req),
  );
  if (!access.ok)
    return sendJson(
      res,
      {
        ok: false,
        code: access.code,
        error:
          "Only the signed-in person sees the test installs on this computer.",
      },
      access.status,
    );
  const installs = await listWaitingInstalls(testPersonSetupDeps());
  return sendJson(res, { ok: true, installs });
}

const GRANT_BODY_MAX = 1024;
async function handleFixtureGrantRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  if ((req.method ?? "GET").toUpperCase() !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, { ok: false, error: "use POST" }, 405);
  }
  const g = checkRequest(req, GUARD, product().cli, product().title);
  const refuse = (code: string, error: string, status = 403) => {
    recordAction(
      auditActorOf(req),
      {
        verb: "fixture-person",
        detail: `${FIXTURE_LABEL} from a grant: refused`,
        outcome: "refused",
        reason: code,
      },
      principalOf(req),
    );
    return sendJson(res, { ok: false, code, error }, status);
  };
  const access = fixtureGrantAccess(
    g.ok ? g.principal : undefined,
    notAPersonOf(req),
    g.ok && !!g.beyond,
  );
  if (!access.ok && access.code === "not_this_machine")
    return refuse(
      "not_this_machine",
      `The ${FIXTURE_LABEL} is made from a grant only on this computer; never through the edge or the network.`,
    );
  if (!access.ok)
    return refuse(
      "person_only",
      `Only your own ${product().title}, at your Allow, makes the ${FIXTURE_LABEL} from a grant: an agent or the ${FIXTURE_LABEL} itself can't.`,
    );
  if (!testInstallNow())
    return refuse(
      "not_test_install",
      notTestInstallRefusal(product().configFile),
    );
  let grant: unknown = undefined;
  let challenge: unknown = undefined;
  let tooBig = false;
  try {
    const raw = await readBodyCapped(req, GRANT_BODY_MAX);
    tooBig = raw === null;
    const b = JSON.parse(raw ?? "{}") as {
      grant?: unknown;
      challenge?: unknown;
    } | null;
    grant = b?.grant;
    challenge = b?.challenge;
  } catch {
    grant = undefined;
  }
  if (tooBig)
    return refuse(
      "body_too_big",
      `The request is over ${GRANT_BODY_MAX} bytes. Nothing was spent.`,
      413,
    );
  const secret = webSecret.current();
  if (!secret) return refuse("no_secret", "This install has no web secret.");
  const t = takeSetupGrant(typeof grant === "string" ? grant : "", {
    secret,
    stateDir: getStateDir(),
    maxSeconds: SETUP_GRANT_MAX_SECONDS,
  });
  grant = undefined;
  if (!t.ok) return refuse(t.code, `The grant was refused: ${t.code}.`);
  const r = setupFixturePerson(getStateDir(), {
    testInstall: true,
    agent: false,
    webSecret: secret,
    configFile: product().configFile,
  });
  if (!r.ok) return refuse(r.code, r.error);
  writeFixtureMadeBy(getStateDir(), "grant");
  syncTestAnnouncement();
  const detail = `${FIXTURE_LABEL} made from a grant by install ${t.from} (${FIXTURE_PRINCIPAL})`;
  recordAction(
    auditActorOf(req),
    { verb: "fixture-person", detail },
    principalOf(req),
  );
  serverLog(`  ${logTimestamp()}  ${detail}`, "lifecycle");
  const answer = identityAnswer(identityKey(secret), challenge);
  return sendJson(res, {
    ok: true,
    testInstall: true,
    ready: true,
    ...(answer ? { answer } : {}),
  });
}

async function handleTestPersonRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  if ((req.method ?? "GET").toUpperCase() !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, { ok: false, error: "use POST" }, 405);
  }
  const g = checkRequest(req, GUARD, product().cli, product().title);
  const onPath =
    g.ok && g.principal?.kind === "person" && g.principal.testPerson === true;
  let command = "";
  try {
    const b = JSON.parse((await readBody(req)) || "{}") as {
      command?: unknown;
    } | null;
    if (typeof b?.command === "string") command = b.command;
  } catch {
    command = "";
  }
  command = command.replace(/[^A-Za-z0-9._ …-]/g, "").slice(0, 120);
  if (!onPath || !testInstallNow()) {
    recordAction(
      auditActorOf(req),
      {
        verb: "test-person",
        detail: `${command || "a command"} as the person: refused`,
        outcome: "refused",
        reason: onPath ? "not_test_bed" : "test_person_refused",
      },
      principalOf(req),
    );
    return sendJson(
      res,
      {
        ok: false,
        code: onPath ? "not_test_bed" : "test_person_refused",
        error: onPath
          ? notTestBedRefusal(product().configFile)
          : testPersonCredentialRefusal(),
      },
      403,
    );
  }
  recordAction(
    null,
    {
      verb: "test-person",
      detail: `${command || "a command"} as the person (the test-person path, a test bed)`,
    },
    principalOf(req),
  );
  serverLog(
    `  ${logTimestamp()}  the CLI acts as the person: ${command || "a command"} (the test-person path, a test bed)`,
    "lifecycle",
  );
  return sendJson(res, { ok: true });
}

const PERSON_VIAS: ReadonlySet<string> = new Set([
  "github",
  "claim",
  "code",
  "link",
]);

function personBrowserSignedIn(): boolean {
  const named = NAMED.works();
  return webSessions
    .list()
    .some(
      (s) =>
        (s.via === undefined || PERSON_VIAS.has(s.via)) &&
        !!s.approveKeyHash &&
        (!named || s.secure === true),
    );
}

function deviceApproverRefusal(
  req: http.IncomingMessage,
): { status: number; code: string; error: string } | null {
  const g = checkRequest(req, GUARD, product().cli, product().title);
  const inBrowser =
    "Approving a device needs a person's signed-in browser: open Settings › Access in a browser where you're signed in, and approve it there.";
  if (!g.ok)
    return {
      status: g.status,
      code: "approve_needs_browser",
      error: inBrowser,
    };
  const p = g.principal;
  if (p?.kind === "agent")
    return {
      status: 403,
      code: "approve_not_agent",
      error:
        "Only a person approves a device, from a signed-in browser (Settings › Access). An agent can't.",
    };
  if (p?.kind === "person-browser" && p.view)
    return {
      status: 403,
      code: "approve_not_agent",
      error:
        "Only a person approves a device, from a signed-in browser (Settings › Access). An agent's view can't.",
    };
  if (p?.kind === "person-browser" && p.fixture)
    return {
      status: 403,
      code: "fixture_cannot_approve",
      error:
        "The fixture person can't approve a device: a person approves it from a signed-in browser (Settings › Access).",
    };
  if (!p || p.kind !== "person-browser" || !g.session)
    return { status: 403, code: "approve_needs_browser", error: inBrowser };
  const ok = approverAllowed(req, g);
  if (ok.ok) return null;
  return { status: 403, code: ok.code, error: ok.error };
}

const CLAIM_NONCES = new ClaimNonces(getStateDir());
async function handleClaim(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  requestId: string,
): Promise<void> {
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  const secret = webSecret.current();
  const check =
    req.method === "GET" && secret
      ? checkClaimCode(url.searchParams.get("claim") ?? "", secret)
      : null;
  if (!check?.ok)
    return sendSignedOut(req, res, {
      pathname: "/auth",
      search: "",
      scope: "den",
      expired: true,
      requestId,
      message: `This setup link was used or has expired. If you didn't open it yourself, someone else may have: check Settings › Access › Linked devices. Sign in below, or run \`${product().cli} web claim-link\` in your own terminal for a new one.`,
    });
  const first = !FIRST_RUN.done() && (await personHere(req));
  if (!first && !FIRST_RUN.done()) return sendFirstRunHere(req, res, requestId);
  const firstNow = first && !FIRST_RUN.done();
  const claimGone = () =>
    sendSignedOut(req, res, {
      pathname: "/auth",
      search: "",
      scope: "den",
      expired: true,
      requestId,
      message: `This setup link was used or has expired. If you didn't open it yourself, someone else may have: check Settings › Access › Linked devices. Sign in below, or run \`${product().cli} web claim-link\` in your own terminal for a new one.`,
    });
  const spendClaim = () => CLAIM_NONCES.consume(check.nonce, check.expiresAt);
  if (!firstNow)
    return sendPairing(
      req,
      res,
      requestId,
      {
        key: "err.signin.claimSetUp",
        message: `${product().title} is already set up, so the setup link doesn't sign in by itself any more. Approve this browser from one that is signed in: Settings › Access, then the code below.`,
      },
      undefined,
      { spend: spendClaim, gone: claimGone },
    );
  if (!spendClaim()) return claimGone();
  const s = startSession(req, "claim");
  res.writeHead(303, {
    Location: withApproveKey("/", s.approveKey),
    "Set-Cookie": s.cookie,
  });
  res.end();
}

const LOGIN_WAIT_PATH = /^\/api\/web\/logins\/([A-Za-z0-9_-]{16,64})$/;
const LOGIN_WAITS = new LoginWaits();

function declaredCommand<T>(
  commands: Record<string, Record<string, T> | undefined> | undefined,
  env: string,
  cmd: string,
): T | undefined {
  const own = (o: object | undefined, k: string) =>
    o !== undefined && Object.prototype.hasOwnProperty.call(o, k);
  if (!own(commands, env)) return undefined;
  const forEnv = commands![env];
  return own(forEnv, cmd) ? forEnv![cmd] : undefined;
}

function reportRouteDeps(): ReportRouteDeps {
  return {
    settings: () =>
      readFeedbackSettings(
        getEngineRoot(),
        path.join(getDistRoot(), product().configFile),
        readUserConfig().feedback,
      ),
    stateDir: () => getStateDir(),
    gh: runGh,
    wordsCheck: reportWordsCheck,
    maskListed: reportMaskListed,
    names: () => {
      const w = readWebUrl();
      let webHost: string | undefined;
      try {
        webHost = w ? new URL(w.url).hostname : undefined;
      } catch {
        webHost = undefined;
      }
      return {
        home: os.homedir(),
        hosts: [os.hostname(), ...(webHost ? [webHost] : [])],
        orgs: [product().name],
      };
    },
    diagnostics: async () => ({
      Den: `${product().cli} ${engineVersion() ?? "?"}`,
      Machine: machineSection(),
    }),
    agentOf: (r) => reportAgentOf(agentPrincipalOf(r), auditActorOf(r)),
    personOf: () => "person",
    flows: GITHUB_CLIENT_ID ? DEVICE_FLOWS : undefined,
    searchOpen: GITHUB.fake ? undefined : publicSearchOpen(GITHUB.api),
    shotHub: REPORT_SHOT_HUB,
    shotMaxBytes: () => shotLimits(readUserConfig()).keptBytes,
    publicRepo: GITHUB.fake ? undefined : publicRepoVisibility(GITHUB.api),
    audit: ({ by, repo, url, added }) =>
      recordAction(
        null,
        {
          verb: "report-file",
          detail: `${added ? "added to" : "filed"} ${url || repo} on ${repo}, by ${by}`,
        },
        by.startsWith("agent:") ? by : undefined,
      ),
    readBody,
    sendJson: (r, body, status) => sendJson(r, body, status),
  };
}

type ApprovalDeps = {
  queue: ApprovalQueue;
  actions: HeldActions;
  enabled: () => boolean;
  autoAllow: (
    action: string,
    agent: string,
    workspace: string | undefined,
  ) => string | null;
  policy: NonNullable<Parameters<typeof handleApprovalRoutes>[4]["policy"]>;
  installMode: () => InstallMode;
  notify: NonNullable<Parameters<typeof handleApprovalRoutes>[4]["notify"]>;
  held: NonNullable<Parameters<typeof handleApprovalRoutes>[4]["held"]>;
  changed: () => void;
  withdrawn: NonNullable<
    Parameters<typeof handleApprovalRoutes>[4]["withdrawn"]
  >;
  webUrl: () => string | null;
  testBedAsker: (actor: string) => boolean;
};
let approvals: ApprovalDeps | null = null;
function testPersonSetupDeps(): TestPersonSetupDeps {
  const base = (port: number) => `http://127.0.0.1:${port}`;
  const timeoutMs = () => addressCheckSettings().timeoutMs;
  return {
    ownId: installIdOf(getStateDir()),
    home: os.homedir(),
    list: () => listAnnounced(announceDir(), { ownStateDir: getStateDir() }),
    alive: (pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch (e) {
        return (e as NodeJS.ErrnoException).code === "EPERM";
      }
    },
    probe: async (a) => {
      const secret = readWebSecret(a.stateDir);
      if (!secret) return false;
      const r = await probeIdentity(base(a.port), {
        key: identityKey(secret),
        timeoutMs: timeoutMs(),
        retries: 0,
      });
      return r.ok;
    },
    waiting: async (a) => {
      try {
        const res = await fetch(`${base(a.port)}/api/web/fixture-person`, {
          redirect: "manual",
          signal: AbortSignal.timeout(timeoutMs()),
        });
        const j = (await res.json()) as {
          testInstall?: unknown;
          ready?: unknown;
        };
        return (
          res.status === 200 && j.testInstall === true && j.ready === false
        );
      } catch {
        return false;
      }
    },
    readSecret: (dir) => readWebSecret(dir),
    ttlSeconds: () => testGrantSeconds(),
    post: async (port, bearer, body) => {
      const res = await fetch(`${base(port)}/api/web/fixture-person/grant`, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs()),
        headers: {
          authorization: `Bearer ${bearer}`,
          "content-type": "application/json",
        },
        body,
      });
      let json: Record<string, unknown> = {};
      try {
        json = (await res.json()) as Record<string, unknown>;
      } catch {
        json = {};
      }
      return { status: res.status, json };
    },
    audit: (row) =>
      auditConfig({ ...row, verb: "test-person-setup" }, getStateDir()),
  };
}

function webUrlSetDeps(): Parameters<typeof webUrlSetAction>[0] {
  return {
    knownHost: addressHostKnown,
    read: () => readWebUrl(),
    set: (url, how) => saveWebUrl(url, how),
    ping: (url, ms) => pingHttp(url, ms),
    checkMs: () => webUrlCheckSeconds() * 1000,
  };
}

function approvalDeps(): ApprovalDeps {
  if (approvals) return approvals;
  const actions = heldActionsPlus(() => approvals?.queue, {
    rules: () => processPathRules(getStateDir()),
    validate: (m) => validateManifest(m),
    workspaceCreateRefusal,
    createWorkspace: (name) => createWorkspace(name, { services: {} }),
    resolveWorkspace: resolveWorkspaceInput,
    activateWorkspace: (name) => activateWorkspace(name),
    workspaceActive: (name) => isWorkspaceActive(name),
    workspaceExists: (name) =>
      Object.prototype.hasOwnProperty.call(
        readWorkspacesFile().workspaces ?? {},
        name,
      ),
    defaultWorkspace: () => getFocusedWorkspaceName() ?? "default",
    serviceTarget: (service, ws) => {
      const resolved = resolveService(service, ws);
      if (!resolved)
        return {
          ok: false,
          error: `Den doesn't know a service "${service}"${ws ? ` in project "${ws}"` : ""}; the services tool lists what it runs`,
        };
      const manifest = readManifest(resolved.repoPath);
      const refusal = placementRefusal(
        resolved.address,
        servicePlacement(manifest, resolved.subsystem, "local"),
        (e) => isProductionEnv(e),
        "up",
      );
      if (refusal) return { ok: false, error: refusal };
      const def = manifest
        ? declaredCommand(
            manifest.services?.[resolved.subsystem]?.commands,
            "local",
            "up",
          )
        : undefined;
      if (def && isInteractiveServiceCommand(def))
        return {
          ok: false,
          error: `"up" for ${resolved.address} needs an interactive terminal: the person runs \`${product().cli} up ${resolved.address}\``,
        };
      const command =
        def === undefined ? undefined : typeof def === "string" ? def : def.cmd;
      return {
        ok: true,
        address: resolved.address,
        ...(command ? { command } : {}),
      };
    },
    tryService: async (address, ws) => {
      const resolved = resolveService(address, ws);
      if (!resolved)
        return {
          ok: false,
          exitCode: null,
          ready: false,
          lines: [`Den no longer knows a service "${address}"`],
        };
      prewarmSudo();
      return collectLifecycleExec(
        {
          resolved,
          cmd: "up",
          workspace: ws,
          env: { E2E_ENVIRONMENT: "local", ...getSudoEnv() },
        },
        {
          run: runServiceCommand,
          health: (r) => checkServiceHealth(r, "local"),
          secretEnv: (a, c, w) => prepareServiceSecretEnv(a, c, w),
        },
      );
    },
    restartDen: async (reason, asked) => {
      const auto = !!asked?.decidedBy?.startsWith("auto:");
      try {
        writeRestartMarker(getStateDir(), {
          id: asked?.id ?? "",
          reason,
          ...(asked?.agent ? { agent: asked.agent } : {}),
          allowed: auto ? "auto" : "person",
          fromVersion: engineVersion() ?? "?",
          fromPid: process.pid,
          at: new Date().toISOString(),
        });
      } catch (e) {
        return {
          ok: false,
          error: `Den couldn't leave its restart note: ${(e as Error).message}`,
        };
      }
      const by = asked?.agent ? `agent:${asked.agent}` : "the person";
      recordAction(
        null,
        {
          verb: "server-restart",
          detail: `asked by ${by}, allowed ${auto ? "by server_agent.self_update: auto" : "by the person"}: ${reason}${asked?.id ? ` [${asked.id}]` : ""}`,
        },
        asked?.agent ? `agent:${asked.agent}` : undefined,
      );
      serverLog(`↻ web restart asked by ${by}: ${reason}`, "lifecycle");
      setTimeout(() => {
        try {
          spawnDetachedWebRestart(PORT);
        } catch (e) {
          serverLog(`  ⚠ web restart failed to spawn: ${(e as Error).message}`);
        }
      }, 250);
      return { ok: true, restarting: true, pid: process.pid };
    },
    installPersonal: isPersonalInstall,
    denVersion: () => engineVersion() ?? null,
    holdForPerson: (action, card, agent) => holdForPerson(action, card, agent),
    updateDen: async (version, reason, asked, o) => {
      const u = await import("../../updates/den-update.js");
      const auto = !!asked?.decidedBy?.startsWith("auto:");
      const by = asked?.agent ? `agent:${asked.agent}` : "the person";
      const root = getDistRoot();
      const engine = getEngineRoot();
      let waitMs: number;
      try {
        waitMs = readServerAgentConfig().updateWaitMs;
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
      const npm = u.npmCommand();
      const cli = denCliCommand();
      const env = webServerEnv(PORT);
      const stateDir = getStateDir();
      const audit = (detail: string) =>
        recordAction(
          null,
          { verb: "server-update", detail: detail.slice(0, 400) },
          asked?.agent ? `agent:${asked.agent}` : undefined,
        );
      audit(
        `asked by ${by}, allowed ${auto ? "by server_agent.self_update: auto" : "by the person"}: to ${version}: ${reason}${asked?.id ? ` [${asked.id}]` : ""}`,
      );
      const res = await u.updateDen(version, {
        root,
        engine,
        stateDir,
        pkg: {
          name: ENGINE_PACKAGE,
          version: engineVersion() ?? "0.0.0",
        },
        npmView: (spec) => u.npmViewVersion(npm, spec, root),
        npm,
        cli: [cli.cmd, ...cli.baseArgs],
        restartEnv: testInstallRestartEnv(),
        run: (argv, cwd) => u.runCommand(argv, cwd, env),
        watch: (script, plan) =>
          u.spawnWatch(
            script,
            plan,
            root,
            env,
            path.join(stateDir, "logs", product().cli, "update-watch.log"),
          ),
        note: (why) => {
          const marker = {
            id: asked?.id ?? "",
            reason: why,
            ...(asked?.agent
              ? { agent: asked.agent }
              : { agent: SERVER_AGENT_ID, by: "den" as const }),
            allowed: (auto ? "auto" : "person") as "auto" | "person",
            fromVersion: engineVersion() ?? "?",
            fromPid: process.pid,
            at: new Date().toISOString(),
          };
          writeRestartMarker(stateDir, marker);
          return { path: restartMarkerPath(stateDir), marker };
        },
        ...(o?.stableNotOlder ? { stableNotOlder: true } : {}),
        ...(auto && autoRestartHold ? { beforeRestart: autoRestartHold } : {}),
        restart: () => {
          serverLog(`↻ update restart asked by ${by}: ${reason}`, "lifecycle");
          setTimeout(() => {
            try {
              spawnDetachedWebRestart(PORT);
            } catch (e) {
              serverLog(
                `  ⚠ web restart failed to spawn: ${(e as Error).message}`,
              );
            }
          }, 250);
        },
        port: PORT,
        pid: process.pid,
        waitMs,
      });
      audit(
        res.ok
          ? `Den ${res.from} → ${res.to}: installed, doctor ran, restarting (the watch rolls back if ${res.to} isn't up in ${Math.round(waitMs / 1000)} s)`
          : `not updated: ${res.error}`,
      );
      return res;
    },
    report: reportHeld(reportRouteDeps()),
    testPersonSetup: testPersonSetupAction(testPersonSetupDeps()),
    agentImport: (a) => runAgentImport(agentWebDeps(), a),
    agentImportSandbox: (persona) => {
      try {
        return importSandboxOff(agentWebDeps(), persona);
      } catch {
        return null;
      }
    },
    prClose: async ({ repo, pr, comment }) => {
      const r = await runGh([
        "pr",
        "close",
        String(pr),
        "--repo",
        repo,
        "--comment",
        comment,
      ]);
      return r.code === 0
        ? { ok: true, repo, pr }
        : {
            ok: false,
            error: `gh pr close: ${(r.stderr || r.stdout).trim().split("\n").slice(-3).join(" ")}`,
          };
    },
    projectCap: {
      read: (project) => ({
        own: ownProjectCap(project),
        install: readAgentsConfig().maxPerProject,
      }),
      write: (project, max) => setProjectCap(project, max),
    },
    approvalPolicy: {
      read: (project) => {
        if (!project) {
          const v = readUserConfig().approvals;
          return v && typeof v === "object"
            ? (v as Record<string, unknown>)
            : undefined;
        }
        const all = readWorkspacesFile().workspaces ?? {};
        if (!Object.hasOwn(all, project))
          throw new Error(`there is no project "${project}"`);
        const v = all[project].approvals;
        return v && typeof v === "object"
          ? (v as Record<string, unknown>)
          : undefined;
      },
      write: (project, setting) => writeApprovals(project, setting),
    },
    agentCreate: {
      check: (a, who) => checkAgentCreate(agentWebDeps(), a, who),
      run: (a) => createAgent(agentWebDeps(), a),
    },
    hubAddress: {
      check: (a, who) =>
        checkHubAddress(
          { readUser: () => readUserConfig() as Record<string, unknown> },
          a,
          who,
        ),
      run: (a) =>
        runHubAddress(
          {
            readUser: () =>
              structuredClone(readUserConfig()) as Record<string, unknown>,
            writeUser: (u) => writeUserConfig(u as UserConfig),
            disconnect: async (force) => {
              const m = await import("../../hub-link/hub-connect.js");
              return new m.HubConnect().disconnect(force);
            },
            switching: async (s) => {
              const m = await import("../../hub-link/hub-switch.js");
              m.beginHubSwitch(await m.hubSwitchDeps(), s);
            },
            changed: async (url) => {
              const m = await import("../../hub-link/hub-change.js");
              return m.noteHub(await m.defaultHubChangeDeps(), { url });
            },
            restart: (reason) =>
              actions.den_restart.run({ reason }) as Promise<{
                ok: boolean;
                error?: string;
              }>,
          },
          a,
        ),
    },
    hubCreate: {
      check: (a, who) => {
        const look = hubCreateLook();
        return look
          ? checkHubCreateHeld(look, a, who)
          : { ok: false, error: "this Den can't read its projects here" };
      },
      run: async (a, asked) =>
        runHubCreateHeld(await defaultHubCreateDeps(), a, asked, agentNameOf),
    },
    stateFolderOwn: {
      check: (a) => checkStateFolderOwn(stateFolderOwnDeps(), a),
      run: (a, asked) => runStateFolderOwn(stateFolderOwnDeps(), a, asked),
    },
    hubOrigin: () => {
      try {
        return readHubConfig()?.url ?? null;
      } catch {
        return null;
      }
    },
    hubLink: {
      check: async (a, who) =>
        checkHubLinkHeld(
          { ...(await defaultHubLinkHeldDeps()), personal: isPersonalInstall },
          a,
          who,
        ),
      run: async (a, asked) =>
        runHubLinkHeld(await defaultHubLinkHeldDeps(), a, asked),
    },
    projectMode: {
      check: (a, who) => checkProjectMode(agentWebDeps(), a, who),
      run: (a) => runProjectMode(agentWebDeps(), a),
    },
    projectMcp: {
      check: (a, who) => checkProjectMcpAdd(agentWebDeps(), a, who),
      run: (a) => runProjectMcpAdd(agentWebDeps(), a),
    },
    projectMcpRemove: {
      check: (a, who) => checkProjectMcpRemove(agentWebDeps(), a, who),
      run: (a) => runProjectMcpRemove(agentWebDeps(), a),
    },
    projectMcpUpdate: {
      check: (a, who) => checkProjectMcpUpdate(agentWebDeps(), a, who),
      run: (a) => runProjectMcpUpdate(agentWebDeps(), a),
    },
    eventFeedAdd: {
      check: (a, who) => checkEventFeedAdd(agentWebDeps(), a, who),
      run: (a, asked) => runEventFeedAdd(agentWebDeps(), a, asked),
    },
    eventFeedRemove: {
      check: (a, who) => checkEventFeedRemove(agentWebDeps(), a, who),
      run: (a) => runEventFeedRemove(agentWebDeps(), a),
    },
    agentFolder: {
      check: (a, who) => checkAgentFolder(agentWebDeps(), a, who),
      run: (a) => runAgentFolder(agentWebDeps(), a),
    },
    appKeys: appKeyOps({
      settings: () => embedSettings(readUserConfig()),
      stateDir: () => getStateDir(),
      serverKeys: () => ServerKeys.at(getStateDir()),
    }),
    gateRunnerToken: gateRunnerTokenOp({
      runners: () => RunnerTokens.at(getStateDir()),
    }),
    ...(() => {
      const box = gateBoxOps({
        store: () => gates(),
        personal: isPersonalInstall,
      });
      return { gateBoxSet: box.set, gateBoxRemove: box.remove };
    })(),
    webUrlSet: webUrlSetAction(webUrlSetDeps()),
    gateRunnerEntry: gateRunnerEntryOp({ store: () => gates() }),
    terminalHostRestart: hostRestartOp({
      refreshing: terminalHostRefreshing,
      personal: isPersonalInstall,
      turnsRunning: async () => {
        const d = agentWebDeps();
        return (await busyAgentHolds(d, await runningAgentIds(d))).length > 0;
      },
      waitSeconds: () => {
        try {
          return readSessionsConfig().hostRestartWaitSeconds;
        } catch {
          return 900;
        }
      },
      start: (o) =>
        refreshTerminalHost(
          agentWebDeps(),
          (line) => serverLog(line, "lifecycle"),
          "held",
          o ?? {},
        ),
      log: (line) => serverLog(line, "lifecycle"),
      hold: (card, agent) =>
        holdForPerson("host_restart", card as HeldCheck, agent),
    }),
    agentMode: {
      check: (a, who) => checkAgentMode(agentWebDeps(), a, who),
      run: (a) =>
        runAgentMode(agentWebDeps(), a, {
          apply: () =>
            import("../../agents/agent-routes.js").then((m) => m.applyModesNow()),
        }),
    },
    agentSandbox: agentSandboxHeldOp(),
    settingChange: settingChangeHeldOp(),
    gateSettings: gateSettingsHeldOp(),
    pinCommit: pinCommitHeldOp(),
    envHoldOn: envHoldOnOp(envHoldOpDeps()),
    envAllowKeep: envAllowKeepOp(envHoldOpDeps()),
    sandboxOn: sandboxOnServerOp(),
    verifyRun: {
      check: (a, who) => checkVerifyRun(verifyDeps(), a, who),
      run: (a, asked) => runVerify(verifyDeps(), a, {}, asked),
    },
    reposRoot: () => getReposRoot(),
    personas: {
      checkCreate: (a, who) => checkPersonaCreate(agentWebDeps(), a, who),
      create: async (a) => ({
        ok: true,
        persona: await runPersonaCreate(agentWebDeps(), a),
      }),
      checkUpdate: (a, who) => checkPersonaUpdate(agentWebDeps(), a, who),
      update: async (a) => ({
        ok: true,
        persona: await runPersonaUpdate(agentWebDeps(), a),
      }),
    },
  });
  approvals = {
    actions,
    queue: createApprovalQueue(actions, () => getStateDir(), {
      ttlMs: () => heldWriteWaitMinutes() * 60_000,
      file: path.join(getStateDir(), HELD_WRITES_FILE),
      onExpire: (a) => void heldWriteLapsed(a),
      onLost: (a, why) => void heldWriteLost(a, why),
    }),
    enabled: () => readMcpConfig().approvals,
    autoAllow: (action, agent, workspace) =>
      selfUpdateAutoAllow(action, agent, workspace, selfUpdateAuto),
    installMode: () => installModeOf(readUserConfig()),
    policy: (action, project, widens, ask) => {
      const user = readUserConfig();
      if (selfUpdateAsks(action, readServerAgentConfig))
        return { kind: "ask", from: "server_agent.self_update: ask" };
      return policyFor(action, {
        widens,
        mode: installModeOf(user),
        ...(ask?.category ? { setting: { category: ask.category } } : {}),
        areas: ask?.areas,
        install: readPolicySetting(user.approvals),
        project: project ? projectPolicy(project) : undefined,
        targets: writeTargets(action, ask?.args ?? {}, project),
        pins: pinsAsWatched(pinnedItems(shellPrefs(user.shell).pins)),
      });
    },
    notify: (a, project) => notePolicyRun(notificationDeps().store, a, project),
    held: (agent, project) =>
      void alertFeed().needs({ agent, workspace: project ?? "", why: "allow" }),
    changed: syncHeldWrites,
    withdrawn: (a, reason) =>
      void noteHeldWithdrawn(
        notificationDeps().store,
        a,
        reason,
        heldProjectOf(a),
      ),
    webUrl: () => peopleWebUrl(),
    testBedAsker: (actor) => testBedAsker(getStateDir(), actor),
  };
  return approvals;
}
function syncHeldWrites(): void {
  try {
    syncHeldBell(
      notificationDeps().store,
      approvals ? approvals.queue.pending() : [],
      { projectOf: heldProjectOf },
    );
  } catch {
    /* empty */
  }
}
function heldProjectOf(a: Approval): string | undefined {
  return typeof a.args.project === "string"
    ? a.args.project
    : a.agent
      ? (readAgentRecord(getStateDir(), a.agent)?.workspace ?? undefined)
      : undefined;
}
async function heldWriteLapsed(a: Approval): Promise<void> {
  let store: ReturnType<typeof notificationDeps>["store"];
  try {
    store = notificationDeps().store;
  } catch {
    return;
  }
  const told = await heldLapsed(a, {
    store,
    projectOf: heldProjectOf,
    tell: tellHeldAsker,
  });
  try {
    recordAction(
      null,
      {
        verb: "approval-expired",
        detail: `lapsed unanswered: ${a.action}: ${a.summary} [${a.id}]; ${a.actor} ${told}`,
      },
      a.actor,
    );
  } catch {
    /* empty */
  }
}
async function tellHeldAsker(agent: string, text: string): Promise<string> {
  const ops = await import("../../agents/agent-ops.js");
  const { webDeps } = await import("../../agents/agent-routes.js");
  const d = webDeps();
  const server = agent === SERVER_AGENT_ID;
  return tellBack(text, {
    state: () =>
      server
        ? ops.serverAgentInputState(d)
        : ops.agentInputState(d, agent, typingHeldIds()),
    type: (t) => ops.typeIntoAgent(d, agent, t),
    dialog: () =>
      server
        ? ops.serverAgentDialogOpen(d)
        : ops.agentDialogKind(d, agent).then((k) => k !== null),
    waitMs: restartWaitSeconds() * 1000,
  });
}
const HELD_WRITES_FILE = "held-writes.json";
async function heldWriteLost(a: Approval | null, why: string): Promise<void> {
  let told = "nobody told";
  try {
    told = await heldLost(a, why, {
      store: notificationDeps().store,
      projectOf: heldProjectOf,
      tell: tellHeldAsker,
    });
  } catch {
    /* empty */
  }
  try {
    recordAction(
      null,
      {
        verb: "approval-lost",
        detail: a
          ? `lost at a restart: ${a.action}: ${a.summary} [${a.id}] (${why}); ${a.actor} ${told}`
          : `lost at a restart: ${why}`,
      },
      a?.actor,
    );
  } catch {
    /* empty */
  }
}
function agentSandboxHeldOp() {
  const deps = (): SandboxSetDeps => ({
    record: (id, project) => agentRecord(agentWebDeps(), id, project),
    agentsConfig: () => readAgentsConfig(),
    write: (id, on) => setUserAgentSandbox(id, on),
    note: (id, n) => writeSandboxNote(getStateDir(), id, n),
    restart: (id, project) =>
      restartAgent(agentWebDeps(), id, project, "after-turn").catch((e) => {
        serverLog(
          `  ⚠ agent_sandbox_set: ${id} didn't restart: ${(e as Error).message}. Restart it from the Agents page`,
          "warn",
        );
      }),
    now: () => new Date().toISOString(),
  });
  return {
    check: (
      a: Record<string, unknown>,
      who?: { agent?: string; project?: string },
    ) => checkAgentSandboxSet(deps(), a, who),
    run: (a: Record<string, unknown>, asked?: { agent?: string }) =>
      runAgentSandboxSet(deps(), a, asked),
  };
}

function settingChangeHeldOp() {
  const deps = () =>
    settingChangeDeps({
      userFile: userConfigPath(),
      stateDir: getStateDir(),
      audit: (detail, reason) =>
        auditConfig({
          verb: "config-write",
          detail,
          ...(reason ? { reason } : {}),
        }),
    });
  return {
    check: (a: Record<string, unknown>, who?: { agent?: string }) => {
      const c = checkSettingChange(deps(), a, who);
      if (!c.ok) return c;
      const { text: _t, before: _b, kind: _k, ...card } = c;
      return card;
    },
    run: async (
      a: Record<string, unknown>,
      asked?: { agent?: string; decidedBy?: string },
    ) =>
      runSettingChange(deps(), a, {
        ...(asked?.agent ? { agent: asked.agent } : {}),
        ...(asked?.decidedBy ? { decidedBy: asked.decidedBy } : {}),
      }),
  };
}

function gateSettingsHeldOp() {
  const deps = (): GateSettingsSetDeps => {
    const user = readUserConfig();
    const mode = installModeOf(user);
    return {
      settings: (patch) => gates().settings(patch),
      write: async (patch, by) => {
        await gateLocked(() => gates().writeSettings(patch, by));
      },
      installMode: () => mode,
      kind: (key, value, before) => settingKind(key, mode, value, before),
      choices: () => readPolicySetting(user.approvals)?.settings,
    };
  };
  return {
    check: (a: Record<string, unknown>) => checkGateSettingsSet(deps(), a),
    run: async (
      a: Record<string, unknown>,
      asked?: { agent?: string; decidedBy?: string },
    ) => runGateSettingsSet(deps(), a, asked),
  };
}

function sandboxOnServerOp(): ReturnType<typeof sandboxOnHeldOp> {
  return sandboxOnHeldOp({
    count: () =>
      legacyAgentIds(listAgentRecords(getStateDir()), readAgentsConfig())
        .length,
    turnOn: () => setUserSandboxOn(),
    personal: isPersonalInstall,
  });
}

function startSandboxOnAsk(): void {
  const ask = () => {
    try {
      const ap = approvalDeps();
      void askSandboxOn(ap.queue, sandboxOnServerOp()).then((asked) => {
        if (asked) syncHeldWrites();
      });
    } catch {
      /* empty */
    }
  };
  ask();
  setInterval(ask, 60 * 60_000).unref();
}

function startHeldWritesBell(): void {
  let shown = true;
  try {
    approvalDeps();
  } catch {
    /* empty */
  }
  syncHeldWrites();
  setInterval(() => {
    const n = approvals ? approvals.queue.pending().length : 0;
    if (!n && !shown) return;
    syncHeldWrites();
    shown = n > 0;
  }, 5000).unref();
}
export function approvalsSettings(
  raw: unknown,
  mode: InstallMode = "strict",
): {
  approvals_policy: string | null;
  approvals_watch: string[];
  approvals_critical: string[];
  approvals_settings: ReturnType<typeof approvalsView>["settings"];
} {
  const v = approvalsView(raw, mode);
  return {
    approvals_policy: v.policy,
    approvals_watch: v.watch,
    approvals_critical: v.critical,
    approvals_settings: v.settings,
  };
}

function denModeConfig(): Pick<DenConfig, "install_mode"> {
  try {
    return { install_mode: readDenConfig().install_mode };
  } catch {
    return { install_mode: "strict" };
  }
}
function denForCaps(): DenConfig {
  try {
    return readDenConfig();
  } catch {
    return {} as DenConfig;
  }
}
function holdForPerson(action: string, card: HeldCheck, agent?: string): void {
  if (!card.ok) return;
  try {
    approvalDeps().queue.request({
      actor: agent ? `agent:${agent}` : "den",
      ...(agent ? { agent } : {}),
      action,
      args: card.args,
      summary: card.summary,
      params: card.params,
      details: card.details,
      ...(card.detailKeys?.length ? { detailKeys: card.detailKeys } : {}),
    });
    syncHeldWrites();
  } catch (e) {
    serverLog(
      `  ⚠ ${action}: not held for the person: ${(e as Error).message}`,
      "lifecycle",
    );
  }
}
function isPersonalInstall(): boolean {
  try {
    return installModeOf(readUserConfig()) === "personal";
  } catch {
    return false;
  }
}
function installModeOf(user: UserConfig): InstallMode {
  return readInstallMode(user, denModeConfig());
}
function writeApprovals(
  project: string | undefined,
  setting: Record<string, unknown> | undefined,
): void {
  const checked = setting
    ? readPolicySetting(
        setting,
        project ? `workspaces.${project}.approvals` : "approvals",
      )
    : undefined;
  const empty = !checked || Object.keys(checked).length === 0;
  if (!project) {
    const user = readUserConfig();
    if (empty) delete user.approvals;
    else user.approvals = checked;
    writeUserConfig(user);
    return;
  }
  const file = readWorkspacesFile();
  const ws = file.workspaces?.[project];
  if (!ws) throw new Error(`there is no project "${project}"`);
  if (empty) delete ws.approvals;
  else ws.approvals = checked;
  writeWorkspacesFile(file);
}
async function runPinCommit(
  version: string,
  policy: boolean,
): Promise<import("../../updates/pin-commit.js").PinStep> {
  const pc = await import("../../updates/pin-commit.js");
  const mode = readServerAgentConfig().pinCommit;
  if (mode === "off")
    return { did: "skipped", version, why: "server_agent.pin_commit: off" };
  let signingKey: string | undefined;
  try {
    signingKey = agentKeyInForce(
      readAgentsConfig().git,
      getStateDir(),
    )?.signingKey;
  } catch {
    signingKey = undefined;
  }
  return pc.commitPin(version, {
    root: getDistRoot(),
    stateDir: getStateDir(),
    git: pc.pinGit(getDistRoot(), { signingKey }),
    mode,
    signed: !!signingKey,
    signaturesRequired: pc.ghSignaturesRequired(
      (argv, cwd) =>
        new Promise((resolve) =>
          execFile(
            argv[0],
            argv.slice(1),
            { cwd, timeout: 30_000, maxBuffer: 1024 * 1024 },
            (err, out, errOut) =>
              resolve({
                code: err
                  ? typeof (err as { code?: unknown }).code === "number"
                    ? (err as { code: number }).code
                    : null
                  : 0,
                out: `${out ?? ""}${errOut ?? ""}`,
              }),
          ),
        ),
      ["gh"],
      getDistRoot(),
    ),
    ...(policy
      ? {
          allow: () => {
            try {
              return policyFor("den_pin_commit", {
                install: readPolicySetting(readUserConfig().approvals),
              }).kind === "ask"
                ? "ask"
                : "run";
            } catch {
              return "ask";
            }
          },
          ask: async (v: string) => {
            const ap = approvalDeps();
            const ok = await ap.actions.den_pin_commit.check({ version: v });
            if (!ok.ok) return false;
            try {
              const a = ap.queue.request({
                actor: "den:update-check",
                action: "den_pin_commit",
                args: ok.args,
                summary: ok.summary,
                params: ok.params,
                details: ok.details,
                ttlMs: updateAskTtlMs(),
              });
              recordAction(null, {
                verb: "approval-ask",
                detail: `den_pin_commit: ${a.summary} [${a.id}]`,
              });
              return true;
            } catch {
              return false;
            }
          },
        }
      : {}),
  });
}

function envHoldOpDeps(): import("../../shared/agents/env-hold-rollout.js").EnvHoldOpDeps {
  return {
    rows: () => {
      const s = readAgentsConfig().envHold;
      if (!s) return [];
      return wouldHold(
        listAgentRecords(getStateDir()),
        s,
        shellEnvNames(),
        (ws) => {
          try {
            return checkProjectEnvAllow(
              ws,
              (
                workspaceEntryOf(ws) as
                  | { agents?: { env_allow?: unknown } }
                  | undefined
              )?.agents?.env_allow,
            );
          } catch {
            return [];
          }
        },
      ).filter((r) => r.names.length > 0);
    },
    turnOn: () => setUserEnvHoldExisting(),
    keep: (names) => addUserEnvAllow(names),
  };
}

function startEnvHoldAsk(): void {
  const ask = () => {
    try {
      const ap = approvalDeps();
      const deps = envHoldOpDeps();
      void askEnvHold(
        ap.queue,
        envAllowKeepOp(deps),
        envHoldOnOp(deps),
        deps.rows,
      ).then((asked) => {
        if (asked) syncHeldWrites();
      });
    } catch {
      return;
    }
  };
  ask();
  setInterval(ask, 60 * 60_000).unref();
}

function pinCommitHeldOp(): import("../../approvals/held-actions.js").HeldOp {
  return {
    check: (a) => {
      const version = typeof a.version === "string" ? a.version.trim() : "";
      if (!semver.valid(version))
        return { ok: false, error: "version: one like 0.4.44" };
      if (version !== engineVersion())
        return {
          ok: false,
          error: `this Den runs ${engineVersion() ?? "?"}, not ${version}`,
        };
      let mode: string;
      try {
        mode = readServerAgentConfig().pinCommit;
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
      if (mode === "off")
        return { ok: false, error: "server_agent.pin_commit is off" };
      return {
        ok: true,
        args: { version },
        summary: `commit the distribution's pin to Den ${version}`,
        params: { version },
        ...reviewLines([
          mode === "pr"
            ? line(
                `Den commits package.json and package-lock.json on the branch den/pin-${version} and opens a pull request.`,
                "ap.det.den_pin_commit.pr",
                { version },
              )
            : line(
                "Den commits package.json and package-lock.json and pushes them to the branch's upstream.",
                "ap.det.den_pin_commit.push",
              ),
          line(
            "Nothing else in the distribution's folder is committed.",
            "ap.det.den_pin_commit.only",
          ),
        ]),
      };
    },
    run: async (a) => {
      const step = await runPinCommit(String(a.version), false);
      void pinBellNotice(step);
      const ok =
        step.did === "pushed" ||
        step.did === "pr" ||
        step.did === "clean" ||
        step.did === "done";
      return ok
        ? { ok: true, step }
        : { ok: false, error: JSON.stringify(step) };
    },
  };
}

async function pinBellNotice(
  step: import("../../updates/pin-commit.js").PinStep,
): Promise<void> {
  try {
    const { pinBellMessage, pinAgentLine } = await import("../../updates/pin-commit.js");
    const line = pinAgentLine(step, product().title);
    if (line) void tellHeldAsker(SERVER_AGENT_ID, line).catch(() => undefined);
    const m = pinBellMessage(step, product().title);
    if (!m) return;
    const store = notificationDeps().store;
    const subject = "record:den-pin";
    store.withdraw(subject, "service");
    store.add({
      kind: "service",
      subject,
      scope: "workspace/den-server",
      text: m.text,
      msg: { key: m.key, vars: m.vars },
      link: m.link,
    });
  } catch {
    /* empty */
  }
}

function projectPolicy(ws: string) {
  const all = readWorkspacesFile().workspaces ?? {};
  return Object.hasOwn(all, ws)
    ? readPolicySetting(all[ws].approvals, `workspaces.${ws}.approvals`)
    : undefined;
}
function selfUpdateAuto(): boolean {
  try {
    return readServerAgentConfig().selfUpdate === "auto";
  } catch {
    return false;
  }
}
function verifyDeps(): VerifyServerDeps {
  return {
    stateDir: () => getStateDir(),
    projectExists: (p) => !!getWorkspaceByName(p),
    focusedProject: () => getFocusedWorkspaceName(),
    repos: (p) => listReposWithManifests(p),
    environments: () => orgEnvironments(),
    verifyConfig: () => readDenConfig().verify,
  };
}
function scheduleDeps(): ScheduleServerDeps {
  return {
    ...verifyDeps(),
    projects: () => workspaceNames(),
    bell: (n) => {
      notificationDeps().store.add(n);
    },
    log: (l) => serverLog(`  ${l}`, "warn"),
  };
}
function waitingAgentIds(): Set<string> {
  const out = new Set<string>(attentionWaiting().keys());
  if (!approvals) return out;
  for (const actor of approvals.queue.waitingActors())
    if (actor.startsWith("agent:")) out.add(actor.slice("agent:".length));
  return out;
}

function needsYouCount(): Promise<number> {
  return needsYouShared(sessionListDeps(), Date.now, alertFeed().latest());
}

function sessionListDeps(): SessionRouteDeps {
  return {
    waitingAgents: waitingAgentIds,
    waitingWhy: waitingReasons,
    activity: attentionActivity,
    rotationPolicy: () => policyResolver(agentWebDeps()),
    restartResume: () => restartResolver(agentWebDeps()),
    modeOf: () => modeResolver(agentWebDeps()),
    agentStates: agentStateDeps,
  };
}

function typingHeldIds(): Set<string> {
  return typingHeld(
    attentionWaiting(),
    approvals ? approvals.queue.waitingActors() : [],
    pausedAgents(),
  );
}

function deliveryHeldIds(): Set<string> {
  return deliveryHeld(
    attentionWaiting(),
    approvals ? approvals.queue.waitingActors() : [],
    pausedAgents(),
  );
}

function waitingReasons(): Map<string, string> {
  const out = new Map<string, string>(attentionWaiting());
  if (approvals)
    for (const actor of approvals.queue.waitingActors())
      if (actor.startsWith("agent:"))
        out.set(actor.slice("agent:".length), "approval");
  return out;
}

function embedWaitingOf(agent: string): EmbedWaiting | null {
  const why = waitingReasons().get(agent);
  if (why && why !== "input") {
    const d = attentionDetail(agent);
    return { why, ...(d ? { what: d.what, since: d.since } : {}) };
  }
  if (pausedAgents().has(agent)) return { why: "paused" };
  return null;
}

const SAFE_MODULE_RE = /^[A-Za-z0-9_@][A-Za-z0-9._@/-]{0,127}$/;


let gateStore: GateStore | undefined;
const gates = (): GateStore => {
  if (gateStore) return gateStore;
  const keepMs = () =>
    (gateStore?.settings().memoryReadingKeepSeconds ?? 30) * 1000;
  gateStore = new GateStore({
    lockWaitMs: 0,
    swap: serverSwapUsedGb({ keepMs }),
    free: serverFreeMemory({ keepMs }),
  });
  return gateStore;
};

let signinViewCache: {
  at: number;
  view: Record<string, unknown> | null;
} | null = null;

function signinCheckMs(): number {
  try {
    const v = Number(
      (readUserConfig().agents as Record<string, unknown> | undefined)
        ?.signin_token_check_seconds,
    );
    return (Number.isFinite(v) && v >= 0 ? v : 300) * 1000;
  } catch {
    return 300_000;
  }
}

async function agentSigninView(
  fresh = false,
): Promise<Record<string, unknown> | null> {
  const now = Date.now();
  if (!fresh && signinViewCache && now - signinViewCache.at < signinCheckMs())
    return signinViewCache.view;
  let view: Record<string, unknown> | null;
  try {
    const st = await agentTokenStatus({
      env: process.env,
      stateDir: getStateDir(),
      probe: true,
    });
    view = {
      configured: st.configured && st.stored !== false,
      set_at: st.setAt,
      age_days: st.ageDays,
      old: st.old,
      store: st.store,
      mode: st.mode,
      process_local: st.processLocal === true,
      no_store: st.noStore === true,
      cred_keychain: st.credInKeychain === true,
      runtime: TOKEN_RUNTIME,
      docs: TOKEN_DOCS ?? null,
    };
  } catch {
    view = null;
  }
  signinViewCache = { at: now, view };
  return view;
}

function agentAccountsView(): {
  runtime: string;
  name: string;
  account: string;
  accounts: Record<string, unknown>[];
}[] {
  const out: {
    runtime: string;
    name: string;
    account: string;
    accounts: Record<string, unknown>[];
  }[] = [];
  for (const id of runtimeIds()) {
    const rt = getRuntime(id);
    if (!rt?.signInTokenEnv) continue;
    try {
      out.push({
        runtime: id,
        name: rt.catalog?.name ?? id,
        account: rt.catalog ? accountNameOf(rt.catalog) : id,
        accounts: accountsView(getStateDir(), id).map((a) => ({
          id: a.id,
          name: a.name,
          letter: a.letter,
          configured: a.configured,
          set_at: a.setAt,
          first: a.first,
        })),
      });
    } catch {
      /* empty */
    }
  }
  return out;
}

function installedServiceMode(): "login" | "always" | null {
  if (process.platform !== "darwin") return null;
  try {
    const { label } = readWebServiceConfig(
      readDenConfig(),
      getDistRoot(),
      os.homedir(),
    );
    return (
      serviceJobState(label, os.homedir(), process.getuid?.() ?? 0)?.mode ??
      null
    );
  } catch {
    return null;
  }
}

function cliRowSettings(user: ReturnType<typeof readUserConfig>) {
  return {
    log_window_lines: user.log_window_lines ?? 20_000,
    local_dev: user.local_dev !== false,
    cli_tabs: user.cli_tabs === true,
    crash_loop: crashLoopSettings(user.web),
    web_bridge: (() => {
      const w = (user.web ?? {}) as Record<string, unknown>;
      return {
        listen: w.bridge_listen === "off" ? "off" : "auto",
        probeSeconds:
          typeof w.bridge_probe_seconds === "number"
            ? w.bridge_probe_seconds
            : 10,
      };
    })(),
    web_github: (() => {
      const w = (user.web ?? {}) as Record<string, unknown>;
      return {
        ownerNameTimeoutSeconds:
          typeof w.owner_name_timeout_seconds === "number"
            ? w.owner_name_timeout_seconds
            : 10,
      };
    })(),
    web_agent_view: (() => {
      const c = webAuthNow();
      return { on: c.agentView, minutes: c.agentViewMinutes };
    })(),
    web_sessions: (() => {
      const c = webAuthNow();
      return { lockWaitMs: c.sessionsLockWaitMs };
    })(),
    web_pairing: (() => {
      const c = webAuthNow();
      return {
        requestsPerMinute: c.pairRequestsPerMinute,
        approveAttempts: c.approveAttempts,
        approveWindowSeconds: c.approveWindowSeconds,
      };
    })(),
    web_ready: (() => {
      try {
        const c = readWebAuthConfig(getDistRoot(), product().configFile);
        return {
          probeSeconds: c.readyProbeSeconds,
          startSeconds: c.startWaitSeconds,
          toolsProbeSeconds: c.toolsProbeSeconds,
        };
      } catch {
        return null;
      }
    })(),
    agent_context: (() => {
      const c = contextWatchSettings(user.agent_context);
      return {
        compaction_loop_count: c.loopCount,
        compaction_loop_minutes: c.loopMinutes,
        pause_after_loop: c.pause,
        instruction_share_percent: c.sharePercent,
        context_tokens: c.contextTokens,
      };
    })(),
    process_lookup: (() => {
      const [first, retry] = lookupTimeouts({}, () => user);
      return { first_seconds: first / 1000, retry_seconds: retry / 1000 };
    })(),
    sessions: (() => {
      try {
        const c = readSessionsConfig(undefined, user);
        return {
          max_concurrent: c.maxConcurrent,
          close_grace_seconds: c.closeGraceSeconds,
          pty_close_seconds: c.ptyCloseSeconds,
          pty_warn_above: c.ptyWarnAbove,
          pty_machine_warn_percent: c.ptyMachineWarnPercent,
          size_claim_grace_seconds: c.sizeClaimGraceSeconds,
          size_leave_grace_seconds: c.sizeLeaveGraceSeconds,
          io_ping_seconds: c.ioPingSeconds,
        };
      } catch {
        return null;
      }
    })(),
    skill_packs: (() => {
      try {
        return skillPacksData(user, denForCaps());
      } catch {
        return null;
      }
    })(),
    agents_limits: agentsLimitsData(user),
    held_writes: { wait_minutes: heldWriteWaitMinutes(() => user) },
    agent_hooks: (() => {
      const c = hookCallSettings(() => user);
      return {
        timeout_seconds: c.timeoutMs / 1000,
        retries: c.retries,
        backoff_seconds: c.backoffMs / 1000,
      };
    })(),
    github: githubWatchConfigView(user),
    agents_list: (() => {
      try {
        return agentsListWaits(() => user);
      } catch {
        return null;
      }
    })(),
    coach: (() => {
      try {
        return {
          enabled: readAgentsConfig(undefined, user).coach?.enabled !== false,
        };
      } catch {
        return null;
      }
    })(),
    agent_issue_writes: (() => {
      try {
        const c = issueWriteSettings(() => user, readDenConfig);
        return {
          roles: c.roles,
          per_hour: c.perHour,
          visibility_minutes: c.visibilityMinutes,
          public: c.publicRepos,
        };
      } catch {
        return null;
      }
    })(),
    agents_shell: (() => {
      try {
        return {
          path_timeout_seconds: agentsShellPathTimeoutSeconds(() => user),
        };
      } catch {
        return null;
      }
    })(),
    agents_draft: (() => {
      try {
        return {
          hold_max_minutes: agentsDraftHoldMaxMinutes(() => user),
        };
      } catch {
        return null;
      }
    })(),
    restore_services_on_boot: (() => {
      try {
        return servicesRestoreOnBoot(() => user);
      } catch {
        return null;
      }
    })(),
    agents_resume: (() => {
      try {
        const r = agentsResume(() => user);
        return {
          batch: r.batch,
          gap_seconds: r.gapSeconds,
          load_ceiling: r.loadCeiling,
          max_wait_seconds: r.maxWaitSeconds,
        };
      } catch {
        return null;
      }
    })(),
    feedback: (() => {
      const f = feedbackSettings(null, {}, user.feedback);
      return {
        visibility_cache_hours: f.visibilityCacheHours,
        visibility_timeout_seconds: f.visibilityTimeoutSeconds,
        visibility_retry_seconds: f.visibilityRetrySeconds,
      };
    })(),
    address_check: (() => {
      const a = addressCheckSettings(() => user);
      return {
        timeout_seconds: a.timeoutMs / 1000,
        retries: a.retries,
        cache_seconds: a.cacheMs / 1000,
        drop_after: a.dropAfter,
        unknown_keep_seconds: (a.unknownKeepMs ?? 300_000) / 1000,
      };
    })(),
    menu_load: { timeout_ms: menuLoadTimeoutMs(() => user) },
    server_log: {
      max_mb: serverLogMaxBytes(user) / (1024 * 1024),
      slow_request_ms: serverLogSetting(user, "slow_request_ms"),
      event_loop_lag_ms: serverLogSetting(user, "event_loop_lag_ms"),
    },
    reports: (() => {
      const l = shotLimits(user);
      const MB = 1024 * 1024;
      return {
        screenshot_keep_days: shotKeepDays(user),
        screenshot_max_mb: l.keptBytes / MB,
        hub_screenshot_max_mb: l.hubBytes / MB,
        hub_timeout_seconds: l.hubTimeoutMs / 1000,
      };
    })(),
    panes_reconnect: (() => {
      try {
        return panesReconnect(() => user);
      } catch {
        return null;
      }
    })(),
  };
}

async function handleRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  try {
    req.url = workspaceUrlIn(
      req.url ?? "/",
      () => readWorkspacesFile().workspaces,
    );
  } catch {
    /* empty */
  }
  // eslint-disable-next-line no-restricted-syntax -- a base to parse the path against, never dialled
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const pathname = url.pathname;
  if (mayWriteSessions(req.method, pathname))
    await webSessions.whenFree(sessionsLockWait());
  const requestId = requestIdOf(req);
  if (!res.headersSent) res.setHeader("X-Request-Id", requestId);
  if (!res.headersSent)
    for (const [k, v] of Object.entries(
      frameHeaders(pathname, () => embedSettings(readUserConfig()).origins),
    ))
      res.setHeader(k, v);
  if (pathname === "/api" || pathname.startsWith("/api/"))
    jsonApiErrors(res, requestId);

  {
    const ext = path.extname(pathname);
    const isStatic = STATIC_EXTS.has(ext) || pathname === "/";
    const isHealthPoll = pathname === "/api/health";
    if (!isStatic && !isHealthPoll) {
      const start = Date.now();
      const method = bold((req.method ?? "GET").padEnd(4));
      res.on("close", () => {
        if (!res.writableFinished)
          noteSlowRequest(req, res, pathname, Date.now() - start, true);
      });
      res.on("finish", () => {
        noteSlowRequest(req, res, pathname, Date.now() - start);
        const ms = dim(`${Date.now() - start}ms`);
        serverLog(
          `  ${logTimestamp()}  ${method}  ${loggedPath(pathname)}  →  ${logStatus(res.statusCode)}  ${ms}` +
            (res.statusCode >= 400 ? dim(`  req ${requestId}`) : ""),
          "request",
        );
      });
    }
  }

  if (!SERVED_METHODS.has((req.method ?? "GET").toUpperCase()))
    return sendMethodNotAllowed(res);

  const guard = checkRequest(req, GUARD, product().cli, product().title);
  if (
    !guard.ok &&
    !(
      (guard.code === "misdirected" ||
        guard.code === "signin_required" ||
        guard.code === "edge_starting") &&
      isPublicAsset(req, pathname)
    )
  ) {
    auditGuardRefusal(req, pathname, guard);
    return sendGuardRefusal(req, res, pathname, guard, requestId, url.search);
  }
  if (guard.ok) setPrincipal(req, guard.principal);
  const opAct =
    guard.ok &&
    guard.principal?.kind === "person-browser" &&
    guard.principal.fixture
      ? operatorAct(req.method ?? "GET", pathname)
      : null;
  if (
    guard.ok &&
    opAct &&
    !operatorRefusal({
      operatorInstall: operatorInstallNow(),
      via: guard.via,
      beyond: guard.beyond,
      method: req.method ?? "GET",
      pathname,
      forwarded: hasForwardingHeaders(req.headers),
      edgeLocal: guard.edgeLocal,
    })
  ) {
    markOperatorAct(req, opAct);
    recordAction(
      auditActorOf(req),
      { verb: "test-operator", detail: `${opAct} ${pathname.slice(0, 200)}` },
      OPERATOR_PRINCIPAL,
    );
  } else if (
    guard.ok &&
    guard.principal?.kind === "person-browser" &&
    guard.principal.fixture
  ) {
    const why = fixtureScopeRefusal(
      req.method ?? "GET",
      pathname,
      routeClass(req.method ?? "GET", pathname),
    );
    if (why) {
      recordAction(
        null,
        {
          verb: "fixture-scope",
          detail: pathname.slice(0, 200),
          outcome: "refused",
          reason: "fixture_scope",
        },
        FIXTURE_PRINCIPAL,
      );
      return sendJson(
        res,
        { ok: false, code: "fixture_scope", error: why },
        403,
      );
    }
  }
  if (
    guard.ok &&
    guard.principal?.kind === "person-browser" &&
    guard.principal.view
  ) {
    const v = guard.principal.view;
    const m = req.method ?? "GET";
    const cls = routeClass(m, pathname);
    const why = guard.beyond
      ? agentViewRefusedText(v.agent)
      : (agentViewScopeRefusal(m, pathname, cls, v.agent) ??
        ((m.toUpperCase() === "GET" || m.toUpperCase() === "HEAD") &&
        agentRefusal(
          viewAgent(v),
          m.toUpperCase(),
          pathname,
          cls ?? "readonly",
          url.searchParams,
        )
          ? agentViewRefusedText(v.agent)
          : null));
    if (why) {
      auditAgentView(
        v.agent,
        v.workspace,
        `${m.toUpperCase()} ${routeTemplate(pathname)}`,
        "agent_view",
      );
      serverLog(
        `  ${logTimestamp()}  ${v.agent} (read-only view) refused ${m.toUpperCase()} ${loggedPath(pathname)}`,
        "request",
      );
      return sendJson(
        res,
        { ok: false, code: "agent_view", error: why, requestId },
        403,
      );
    }
    if (
      (m === "GET" || m === "HEAD") &&
      !pathname.startsWith("/api/") &&
      !STATIC_EXTS.has(path.extname(pathname))
    ) {
      auditAgentView(v.agent, v.workspace, `viewed ${routeTemplate(pathname)}`);
      serverLog(
        `  ${logTimestamp()}  ${v.agent} (read-only view) viewed ${loggedPath(pathname)}`,
        "request",
      );
    }
  }
  if (
    guard.ok &&
    guard.principal?.kind === "person-browser" &&
    guard.principal.session &&
    !guard.principal.view &&
    req.method === "GET" &&
    req.headers["sec-fetch-dest"] === "document" &&
    !res.headersSent
  ) {
    const https = httpsOf(req, guard.via);
    const id = readSessionCookie(req.headers.cookie, PORT, https);
    if (id) res.setHeader("Set-Cookie", sessionSetCookie(id, https));
  }
  if (guard.ok && guard.via === "edge" && httpsOf(req, "edge")) {
    NAMED.saw(hostNameOf(req));
    LOCAL_NAMED.saw(hostNameOf(req));
  }
  if (sendToNamedAddress(req, res, url, guard)) return;
  if (guard.ok && guard.principal?.kind === "agent") closeLockForThisRequest();
  if (guard.ok) {
    const owner = ledgerOwner(guard.principal);
    const requestStatusPath = /^\/(?:api\/)?requests\/([^/]*)$/.exec(pathname);
    if (req.method === "GET" && requestStatusPath) {
      const id = requestStatusPath[1];
      if (!validRequestId(id))
        return send400(res, "a request id is 8 to 64 letters, digits or -");
      return sendJson(res, { id, ...REQUEST_LEDGER.status(owner, id) });
    }
    if (await ledgerGate(REQUEST_LEDGER, req, res, owner)) return;
  }

  if (
    pathname === "/auth" &&
    (req.method === "GET" || req.method === "HEAD" || req.method === "POST")
  )
    return handleAuth(req, res, url, requestId);
  if (pathname === "/attest" && (req.method === "GET" || req.method === "HEAD"))
    return handleAttest(req, res, url, guard, requestId);
  if (pathname === "/api/web/logins" && req.method === "POST") {
    if (await personCallerRefused(req, res, guard, pathname)) return;
    let body: { nonce?: unknown; code?: unknown; expiresAt?: unknown } = {};
    try {
      body = (JSON.parse((await readBody(req)) || "{}") ?? {}) as typeof body;
    } catch {
      return send400(res, "the body must be JSON: { nonce, expiresAt }");
    }
    const exp = Number(body.expiresAt);
    const id =
      Number.isFinite(exp) &&
      exp > Date.now() &&
      exp - Date.now() <= LOGIN_CODE_MAX_TTL_MS + 5_000
        ? LOGIN_WAITS.register(
            String(body.nonce ?? ""),
            body.code === undefined ? undefined : String(body.code),
            exp,
          )
        : null;
    if (!id) return send400(res, "not a login link's nonce and expiry");
    res.setHeader("Cache-Control", "no-store");
    return sendJson(res, { ok: true, id, firstRun: !FIRST_RUN.done() });
  }
  {
    const w = LOGIN_WAIT_PATH.exec(pathname);
    if (w && (req.method === "GET" || req.method === "HEAD")) {
      res.setHeader("Cache-Control", "no-store");
      const v = LOGIN_WAITS.get(w[1]);
      if (!v) return sendJson(res, { ok: false, state: "expired" }, 404);
      return sendJson(res, {
        ok: true,
        state: v.state,
        ...(v.device ? { device: v.device } : {}),
        ...(v.client ? { client: v.client } : {}),
        ...(v.usedAt ? { usedAt: new Date(v.usedAt).toISOString() } : {}),
        expiresAt: new Date(v.expiresAt).toISOString(),
      });
    }
  }
  if (
    pathname === "/signin" &&
    (req.method === "GET" || req.method === "HEAD")
  ) {
    const again = url.searchParams.get("again") === "1";
    if (
      guard.ok &&
      (guard.session || guard.principal?.kind === "person") &&
      !again
    ) {
      res.writeHead(303, {
        Location: safeNext(url.searchParams.get("next")),
        "Cache-Control": "no-store",
      });
      res.end();
      return;
    }
    return sendSignedOut(req, res, {
      pathname,
      search: url.search,
      scope: "den",
      requestId,
      message: signinMessage("den", product().cli, product().title),
    });
  }
  if (
    pathname.startsWith("/api/sessions/") &&
    pathname !== SESSION_HELPERS_PATH
  ) {
    await sendSessionHttp(req, res, pathname);
    return;
  }
  if (guard.ok && isGatePath(pathname)) {
    await handleGateRoutes(req, res, pathname, {
      store: gates,
      title: product().title,
      runners: () => RunnerTokens.at(getStateDir()),
    });
    return;
  }
  if (guard.ok && isAppFeedPath(pathname)) {
    await handleAppFeedRoutes(req, res, pathname, url);
    return;
  }
  if (guard.ok && pathname === SUBAGENT_START_PATH) {
    await handleSubagentStart(req, res, {
      agentOf: (r) => {
        const a = agentPrincipalOf(r);
        return a ? a.actor.slice("agent:".length) : null;
      },
      gate: async (id) =>
        subagentGate.decide(id, await runningSubagents(agentWebDeps())),
    });
    return;
  }
  if (guard.ok && pathname === "/api/agents/self/view") {
    if (req.method !== "POST") return sendMethodNotAllowed(res);
    return handleAgentViewRequest(req, res, guard);
  }
  if (guard.ok && pathname === ISSUE_WRITE_PATH) {
    await handleIssueWriteRoute(req, res, pathname, issueWriteDeps(req));
    return;
  }
  if (guard.ok && isNotificationPath(pathname)) {
    await handleNotificationRoutes(req, res, pathname, {
      ...notificationDeps(),
      held: () => (approvals ? approvals.queue.pending() : []),
      gateOverruns: () => bellGateOverruns(gates()),
      needsYou: needsYouCount,
    });
    return;
  }
  if (guard.ok && isGithubWatchPath(pathname)) {
    const { githubWatcher, watchFollowUps } = await import(
      "../../github/github-watch-service.js"
    );
    const { projectRepos } = await import("../../projects/project-repos.js");
    await handleGithubWatchRoutes(req, res, pathname, {
      watcher: githubWatcher,
      followUps: watchFollowUps,
      reposOf: projectRepos,
      allRepos: () => [
        ...new Set(
          Object.keys(readWorkspacesFile().workspaces ?? {}).flatMap((ws) =>
            projectRepos(ws),
          ),
        ),
      ],
    });
    return;
  }
  if (
    guard.ok &&
    isApprovalPath(pathname) &&
    (await handleApprovalRoutes(req, res, pathname, guard, approvalDeps()))
  )
    return;
  if (
    guard.ok &&
    isSchedulePath(pathname) &&
    (await handleScheduleRoutes(req, res, pathname, guard, scheduleDeps))
  )
    return;
  if (req.method === "POST" && PERSON_GRANT_ROUTES.includes(pathname)) {
    if (await personCallerRefused(req, res, guard, pathname)) return;
    const g = guard.ok ? guard : null;
    const ok = g ? personGrantAllowed(req, g, printedCli()) : null;
    if (!ok?.ok) {
      recordAction(
        auditActorOf(req),
        {
          verb: "person-grant",
          detail: pathname,
          outcome: "refused" as const,
          reason: "signin_to_approve",
        },
        principalOf(req),
      );
      return sendJson(
        res,
        {
          ok: false,
          code: "signin_to_approve",
          error: ok && !ok.ok ? ok.error : "Sign in first.",
        },
        403,
      );
    }
  }
  if (
    isGithubRoute(pathname) &&
    (await handleGithubRoutes(req, res, pathname, {
      flows: DEVICE_FLOWS,
      clientId: () => GITHUB_CLIENT_ID,
      client: (r) => {
        const g = checkRequest(r, GUARD, product().cli, product().title);
        return g.ok ? g.client : undefined;
      },
      https: (r) => {
        const g = checkRequest(r, GUARD, product().cli, product().title);
        return httpsOf(r, g.ok ? g.via : null);
      },
      tokensExpire: () => GITHUB_TOKENS_EXPIRE,
      cli: product().cli,
      sendJson,
      readBody,
      signIn: startSession,
      edgeRoutes: denEdgeRoutes,
      mintLink: (origin) => {
        const secret = webSecret.current();
        if (!secret) return null;
        const now = Date.now();
        const ttl = webAuthNow().loginLinkTtlMs;
        return {
          url: loginLink(origin, mintLoginCode(secret, now, ttl)),
          expiresAt: now + ttl,
        };
      },
      log: (l) => serverLog(l, "lifecycle"),
      stateDir: getStateDir,
      claimRules: claimRulesNow,
      spendAttest,
    }))
  )
    return;

  if (pathname === "/api/web/fixture-person")
    return handleFixturePersonRoute(req, res);
  if (pathname === "/api/web/fixture-person/setup-secret")
    return handleFixtureSetupSecretRoute(req, res);
  if (pathname === "/api/web/test-installs")
    return handleTestInstallsListRoute(req, res);
  if (pathname === "/api/web/fixture-person/grant")
    return handleFixtureGrantRoute(req, res);
  if (pathname === "/api/web/test-person")
    return handleTestPersonRoute(req, res);

  if (
    isPairRoute(pathname) &&
    (await handlePairRoutes(req, res, pathname, {
      pairs: PAIRS,
      sendJson,
      readBody,
      signIn: (r) => startSession(r, "code"),
      client: (r) => {
        const g = checkRequest(r, GUARD, product().cli, product().title);
        return g.ok ? g.client : undefined;
      },
      clientName: (c) => meshNameOf(c),
      approver: deviceApproverRefusal,
      linkEnded: (link, how, r) => {
        if (how === "denied") return LOGIN_WAITS.denied(link);
        const g = checkRequest(r, GUARD, product().cli, product().title);
        LOGIN_WAITS.used(link, {
          device: deviceName(r.headers["user-agent"]),
          ...(g.ok && g.client ? { client: g.client } : {}),
        });
      },
      audit: (r, verb, detail, refused) =>
        recordAction(
          auditActorOf(r),
          {
            verb,
            detail,
            ...(refused
              ? { outcome: "refused" as const, reason: refused }
              : {}),
          },
          principalOf(r),
        ),
    }))
  )
    return;

  if (
    (req.method !== "GET" && req.method !== "HEAD") ||
    /\/(exec|sync)$/.test(pathname)
  ) {
    servicesCache.clear();
    clearReadCache();
  }

  if (pathname.startsWith("/api/") && !CONFIG_FREE_ROUTES.has(pathname))
    assertDenConfigValid();
  if (
    wantsHtmlPage(req, pathname) &&
    !CONFIG_FREE_PAGES.has(pathname) &&
    (path.extname(pathname) === ".html" ||
      !STATIC_EXTS.has(path.extname(pathname)))
  )
    assertDenConfigValid();

  if (pathname === "/settings" || pathname === "/settings.html") {
    return serveFile(res, path.join(PUBLIC_DIR, "settings.html"));
  }
  if (
    (pathname === "/local-dev" || pathname === "/local-dev.html") &&
    url.searchParams.has("settings")
  ) {
    res.writeHead(302, { Location: "/settings#editor" });
    res.end();
    return;
  }
  if (
    pathname === "/" ||
    pathname === "/local-dev" ||
    pathname === "/local-dev.html"
  ) {
    if (!isLocalEnabled()) {
      res.writeHead(302, { Location: "/verify" });
      res.end();
      return;
    }
    if (pathname === "/" && (await freshDen()))
      return serveFile(res, path.join(PUBLIC_DIR, "server-agent.html"));
    return serveFile(res, path.join(PUBLIC_DIR, "local-dev.html"));
  }

  if (pathname === "/server-agent" || pathname === "/server-agent.html") {
    return serveFile(res, path.join(PUBLIC_DIR, "server-agent.html"));
  }

  if (pathname === "/graph" || pathname === "/graph.html") {
    if (!isLocalEnabled()) {
      res.writeHead(302, { Location: "/verify" });
      res.end();
      return;
    }
    return serveFile(
      res,
      path.join(PUBLIC_DIR, "local-dev.html"),
      graphPageHtml,
    );
  }

  if (
    handleAgentLink(req, res, pathname, url.searchParams, {
      stateDir: () => getStateDir(),
      workspaceExists: (ws) => Boolean(readWorkspacesFile().workspaces[ws]),
      urlMax: () => embedSettings(readUserConfig()).url_max_chars,
      contextProblem: contextUrlProblem,
      serveAgents: (r) => {
        const bad = sectionConfigError("agents");
        if (bad && wantsHtmlPage(req, pathname)) throw bad;
        serveFile(r, path.join(PUBLIC_DIR, "agents.html"));
      },
      sendProblem: (q, r, p) =>
        sendErrorPage(q, r, {
          status: p.status,
          code: "agent_link",
          path: pathname,
          message: p.message,
          link: {
            reason: p.reason,
            project: p.project,
            agent: p.agent,
            ...(p.max !== undefined ? { max: p.max } : {}),
          },
          requestId,
        }),
    })
  )
    return;

  if (
    await handleEmbedRoutes(req, res, pathname, {
      settings: () => embedSettings(readUserConfig()),
      agents: () => agentWebDeps(),
      stateDir: () => getStateDir(),
      publicDir: PUBLIC_DIR,
      servePage: (r, file, fill) => serveFile(r, file, fill),
      agentCaller: (q) => !!agentPrincipalOf(q),
      actor: (q) => auditActorOf(q),
      principal: (q) => principalOf(q),
      serverKeys: () => ServerKeys.at(getStateDir()),
      inputState: (id) => agentInputState(agentWebDeps(), id),
      waitingOf: (id) => embedWaitingOf(id),
      relay: async (dv) =>
        (await import("../../hub-link/hub-delivery-service.js")).relayMessage(dv),
    })
  )
    return;

  {
    const to = terminalLinkRedirect(pathname, url.searchParams);
    if (to) {
      res.writeHead(302, { Location: to });
      res.end();
      return;
    }
  }
  if (pathname === "/terminals") {
    const bad = sectionConfigError("agents");
    if (bad && wantsHtmlPage(req, pathname)) throw bad;
    return serveFile(
      res,
      path.join(PUBLIC_DIR, "agents.html"),
      terminalsPageHtml,
    );
  }

  if (pathname === "/agents" || pathname === "/agents.html") {
    const bad = sectionConfigError("agents");
    if (bad && wantsHtmlPage(req, pathname)) throw bad;
    return serveFile(res, path.join(PUBLIC_DIR, "agents.html"));
  }

  if (pathname === "/verify" || pathname === "/verify.html") {
    return serveFile(res, path.join(PUBLIC_DIR, "verify.html"));
  }
  if (pathname === "/tests") {
    res.writeHead(301, { Location: "/verify" });
    res.end();
    return;
  }
  if (pathname === "/test-runs" || pathname === "/index.html") {
    return serveFile(res, path.join(PUBLIC_DIR, "index.html"));
  }

  if (pathname === "/services" || pathname === "/services.html") {
    return serveFile(res, path.join(PUBLIC_DIR, "services.html"));
  }
  if (pathname === "/environments" || pathname === "/environments.html") {
    return serveFile(res, path.join(PUBLIC_DIR, "environments.html"));
  }

  if (pathname === "/release" || pathname === "/release.html") {
    return serveFile(res, path.join(PUBLIC_DIR, "release.html"));
  }

  if (pathname === "/edge" || pathname === "/edge.html") {
    return serveFile(res, path.join(PUBLIC_DIR, "edge.html"));
  }

  if (pathname === "/logs") {
    return serveFile(res, path.join(PUBLIC_DIR, "logs.html"));
  }

  if (handleThemeRoutes(req, res, pathname, themeDeps)) return;
  if (
    handleWebUrlRoutes(req, res, pathname, {
      isAgent: (r) => !!(agentPrincipalOf(r) || auditActorOf(r)),
      read: () => readWebUrl(),
      set: (url, how) => saveWebUrl(url, how),
      who: (r) => principalOf(r),
      ping: (url, ms) => pingHttp(url, ms),
      checkMs: () => webUrlCheckSeconds() * 1000,
      readBody,
      sendJson: (r, body, status) => sendJson(r, body, status),
      aliases: addressAliases,
      here: aliasHere,
      works: () => NAMED.works(),
      owner: adoptOwner,
    })
  )
    return;
  if (
    await handleAddressRoutes(req, res, pathname, {
      key: () => {
        const s = webSecret.current();
        return s ? identityKey(s) : null;
      },
      check: () => {
        const s = webSecret.current();
        return checkAddress({
          webPort: PORT,
          wanted: readWebUrl()?.url ?? null,
          key: s ? identityKey(s) : null,
          cli: product().cli,
          settings: addressCheckSettings(),
        });
      },
      edge: async () => {
        let cfg: ReturnType<typeof readEdgeConfig>;
        try {
          cfg = readEdgeConfig();
        } catch {
          return null;
        }
        const container = edgeNames(cfg.org).container;
        let state = "absent";
        try {
          state = containerState(container);
        } catch {
          state = "absent";
        }
        return {
          container,
          state,
          publish: !!cfg.ports,
          ports: cfg.ports
            ? await Promise.all([
                portState(cfg.ports.http),
                portState(cfg.ports.https),
              ])
            : null,
        };
      },
      cacheMs: () => addressCheckSettings().cacheMs,
      setPublishOff: () => {
        const user = readUserConfig() as Record<string, unknown>;
        const edge =
          user.edge &&
          typeof user.edge === "object" &&
          !Array.isArray(user.edge)
            ? (user.edge as Record<string, unknown>)
            : {};
        mergeUserConfig({ edge: { ...edge, publish: false } } as never);
      },
      takeOver: async (container) => {
        const r = edgeSh("docker", ["stop", container]);
        if (r.code !== 0)
          throw new Error(r.err || `docker stop ${container} failed`);
        await runEdgeUp({ log: (l) => serverLog(`  ${l}`, "lifecycle") });
      },
      isAgent: (r) => !!(agentPrincipalOf(r) || auditActorOf(r)),
      log: (l) => serverLog(`  ${l}`, "lifecycle"),
      sendJson: (r, body, status) => sendJson(r, body, status),
    })
  )
    return;
  if (
    handleSignInTokenRoute(req, res, pathname, {
      isAgent: (r) => !!(agentPrincipalOf(r) || auditActorOf(r)),
      save: (token) =>
        saveAgentToken(token, { stateDir: getStateDir(), inDen: true }),
      clear: () => clearAgentToken({ stateDir: getStateDir() }),
      status: () => agentSigninView(true),
      log: (l) => serverLog(`  ${l}`, "lifecycle"),
      readBody,
      sendJson: (r, body, status) => sendJson(r, body, status),
    })
  )
    return;
  if (
    handleEdgeUpRoute(req, res, pathname, {
      isAgent: (r) => !!(agentPrincipalOf(r) || auditActorOf(r)),
      run: async () => {
        const up = await runEdgeUp({
          log: (l) => serverLog(`  ${l}`, "lifecycle"),
        });
        EDGE_TRUST.held = null;
        void EDGE_PEERS.refresh(true);
        return up.outcome;
      },
      log: (l) => serverLog(`  ${l}`, "lifecycle"),
      sendJson: (r, body, status) => sendJson(r, body, status),
    })
  )
    return;
  if (
    handleAccountsRoute(req, res, pathname, {
      isAgent: (r) => !!(agentPrincipalOf(r) || auditActorOf(r)),
      add: (runtime, name) => void addAccount(getStateDir(), runtime, name),
      order: (runtime, ids) =>
        void setAccountOrder(getStateDir(), runtime, ids),
      remove: async (runtime, account) => {
        const r = await removeAccount({
          runtimeId: runtime,
          accountId: account,
          stateDir: getStateDir(),
          inDen: true,
        });
        await agentSigninView(true);
        return {
          label: accountLabel(r.removed, signInRuntime(runtime).account),
          ...(r.cleared.cleared ? { store: r.cleared.store } : {}),
        };
      },
      saveToken: async (runtime, account, token) => {
        const r = await saveAccountToken(token, {
          runtimeId: runtime,
          accountId: account,
          stateDir: getStateDir(),
          inDen: true,
        });
        await agentSigninView(true);
        return r;
      },
      view: () => agentAccountsView(),
      log: (l) => serverLog(`  ${l}`, "lifecycle"),
      readBody,
      sendJson: (r, body, status) => sendJson(r, body, status),
    })
  )
    return;
  if (
    handleKeepRunningRoutes(req, res, pathname, {
      isAgent: (r) => !!(agentPrincipalOf(r) || auditActorOf(r)),
      platform: () => process.platform,
      installed: installedServiceMode,
      sudoReady: () => hasSudoPassword() || hasPasswordlessSudo(),
      current: () => {
        try {
          return agentsKeepRunningAfterLogout();
        } catch {
          return undefined;
        }
      },
      save: (on) => {
        const user = readUserConfig() as Record<string, unknown>;
        const r = patchCliRows(user, { keep_running_after_logout: on });
        if (!r.ok) throw new Error(r.error);
        writeUserConfig(user as UserConfig);
      },
      install: (mode) =>
        cmdService(["install", "--mode", mode], {
          handOff: true,
          run: detachedRunner(
            path.join(getStateDir(), "logs", "service-apply.log"),
            () => getSudoEnv(),
          ),
          log: (l) => serverLog(l, "lifecycle"),
        }),
      cli: product().cli,
      readBody,
      sendJson: (r, body, status) => sendJson(r, body, status),
    })
  )
    return;
  if (
    handleReportRoutes(req, res, pathname, {
      ...reportRouteDeps(),
      shotReader: (r) => shotReaderOf(r, guard),
      filedByFixture: () =>
        guard.ok &&
        guard.principal?.kind === "person-browser" &&
        guard.principal.fixture === true,
    })
  )
    return;

  if (serveUiAsset(res, pathname, PUBLIC_DIR)) return;

  if (pathname === "/workspace-picker.js") {
    return serveFile(res, path.join(PUBLIC_DIR, "workspace-picker.js"));
  }
  if (pathname === "/project-colour-picker.js") {
    return serveFile(res, path.join(PUBLIC_DIR, "project-colour-picker.js"));
  }

  if (
    pathname === "/favicon.ico" ||
    pathname === "/favicon.svg" ||
    pathname === "/apple-touch-icon.png" ||
    pathname === "/icon-192.png" ||
    pathname === "/icon-512.png" ||
    pathname === "/icon-maskable-512.png" ||
    pathname === "/site.webmanifest"
  ) {
    serveSiteFile(res, pathname, product().title);
    return;
  }
  if (pathname === "/manifest.webmanifest") {
    serveSiteFile(res, "/site.webmanifest", product().title);
    return;
  }

  if (pathname === "/report" || pathname.startsWith("/report/")) {
    const relPath = pathname.slice("/report".length) || "/index.html";
    const filePath = path.resolve(path.join(REPORT_DIR, relPath));

    if (
      filePath !== REPORT_DIR &&
      !filePath.startsWith(REPORT_DIR + path.sep)
    ) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    const target =
      fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()
        ? path.join(filePath, "index.html")
        : filePath;

    return serveUntrustedFile(res, target);
  }

  if (pathname === "/api/orgs") {
    const ctx = readOrgContext();
    const catalog = ctx.catalog;
    const orgs = withOrgMembership(
      listOrgs(catalog, ctx.config.orgs ?? {}),
      resolveAllWorkspaceOrgs(),
      ctx.file,
      ctx.config,
    );
    if (url.searchParams.get("repos") !== "1") return sendJson(res, orgs);
    const repos = Object.fromEntries(
      Object.keys(catalog).map((r) => [r, orgOf(r, catalog, ctx.config.orgs)]),
    );
    return sendJson(res, { orgs, repos });
  }

  if (pathname === "/api/environments") {
    try {
      const allEnvs = await envSelector.getAvailableEnvironments();
      const { environments: enabledEnvs } = readDenConfig();
      const envs = allEnvs.filter((e) => enabledEnvs.includes(e));
      return sendJson(res, envs);
    } catch (err) {
      serverLog(`  ⚠ /api/environments: ${(err as Error).message}`);
      return sendJson(res, ["local"]);
    }
  }

  if (pathname === "/api/app-url") {
    const env = url.searchParams.get("env") ?? "local";
    try {
      const cfgPath = path.join(ROOT, "config", "environments", `${env}.json`);
      const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf-8")) as {
        baseUrls?: { web?: string };
      };
      return sendJson(res, { url: cfg.baseUrls?.web ?? null });
    } catch (err) {
      serverLog(`  ⚠ /api/app-url: ${(err as Error).message}`);
      return sendJson(res, { url: null });
    }
  }

  if (pathname === "/api/modules") {
    const pillar = url.searchParams.get("pillar") as Pillar | null;
    if (!pillar) return send400(res, "pillar required");
    try {
      const modules = await moduleScanner.scanModules(pillar);
      return sendJson(
        res,
        modules.map((m) => ({
          name: m.name,
          displayName: m.displayName,
          icon: m.icon,
          testCount: m.testCount,
          optionalFields: m.optionalFields ?? [],
        })),
      );
    } catch (err) {
      serverLog(`  ⚠ /api/modules: ${(err as Error).message}`);
      return sendJson(res, []);
    }
  }

  if (pathname === "/api/security/latest") {
    const env = url.searchParams.get("env") ?? "local";
    const modes = ["baseline", "api", "full"];
    return sendJson(
      res,
      modes
        .map((m) => readLatestSummary(env, m))
        .filter((x): x is NonNullable<typeof x> => x !== null),
    );
  }
  if (pathname.startsWith("/reports/security/")) {
    const root = securityReportsDir();
    const rel = decodeURIComponent(pathname.slice("/reports/security/".length));
    const file = path.resolve(root, rel);
    if (!file.startsWith(root + path.sep) || !/\.(html|json)$/.test(file))
      return send404(res);
    try {
      const body = fs.readFileSync(file);
      res.writeHead(200, {
        "Content-Type": file.endsWith(".html")
          ? "text/html; charset=utf-8"
          : "application/json",
        ...UNTRUSTED_FILE_HEADERS,
      });
      res.end(body);
      return;
    } catch {
      return send404(res);
    }
  }

  if (pathname === "/api/audit/cli" && req.method === "POST") {
    const r = await cliAuditRequest(req, {
      principal: principalOf(req),
      actor: auditActorOf(req),
      budget: CLI_AUDIT_BUDGET,
      record: recordSentAuditRow,
      remember: rememberSentAuditCopy,
    });
    return sendJson(res, r.body, r.status);
  }

  if (pathname === "/api/activity" && req.method === "POST") {
    const actor = auditActorOf(req);
    if (!actor) return sendJson(res, { error: "agents only" }, 403);
    const raw = await readBody(req).catch(() => "");
    if (raw.length > 4096) return send400(res, "report too large");
    let report: Record<string, unknown> = {};
    try {
      report = JSON.parse(raw || "{}") as Record<string, unknown>;
    } catch {
      return send400(res, "invalid JSON");
    }
    if (typeof report.repo !== "string" && report.path !== undefined) {
      let repo: string | null = null;
      try {
        repo = repoAtPath(report.path, allWorkspaceCheckouts());
      } catch {
        /* empty */
      }
      if (repo) report = { ...report, repo };
    }
    if (report.crossWorkspace !== undefined) {
      const crossed = recordCrossWorkspace(actor, report, principalOf(req));
      if (!crossed) return send400(res, "not a cross-workspace report");
      return sendJson(res, { recorded: true, ts: crossed.ts });
    }
    const entry = recordAgentRefusal(actor, report, principalOf(req));
    return sendJson(res, { recorded: true, ts: entry.ts });
  }

  if (await handleReadonlyRoutes(req, res, pathname, url)) return;

  if (await handleVerifyRoutes(req, res, pathname, verifyDeps)) return;

  if (
    await handleOnboardRoutes(
      req,
      res,
      pathname,
      url,
      (onboardDeps ??= defaultOnboardRouteDeps(
        (m) => validateManifest(m),
        ENGINE.loaded.version ?? engineVersion() ?? "unknown",
      )),
    )
  )
    return;

  if (pathname === "/api/test-sources") {
    const focusWhy = agentFocusedReadRefusal(
      req,
      pathname,
      url.searchParams,
      getActiveWorkspace()?.name,
    );
    if (focusWhy)
      return sendJson(
        res,
        { ok: false, code: "agent_forbidden", error: focusWhy },
        403,
      );
    const pillar = url.searchParams.get("pillar");
    if (
      pillar !== "synthetic" &&
      pillar !== "smoke" &&
      pillar !== "journeys" &&
      pillar !== "security"
    ) {
      return sendJson(res, []);
    }
    try {
      return sendJson(res, await collectTestSources(pillar));
    } catch (err) {
      serverLog(`  ⚠ /api/test-sources: ${(err as Error).message}`);
      return sendJson(res, []);
    }
  }

  if (pathname === "/api/server-log") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    const emit = (obj: unknown): void => {
      try {
        res.write(`data: ${JSON.stringify(obj)}\n\n`);
      } catch {
        /* empty */
      }
    };
    emit({ type: "history", entries: LOG_RING.history() });
    const stop = LOG_RING.subscribe((entry) => emit({ type: "log", entry }));
    req.on("close", stop);
    return;
  }

  if (pathname === "/api/perf-report/current") {
    const report = loadCurrentPerfRunReport(ROOT);
    if (!report) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "No perf report available" }));
      return;
    }

    return sendJson(res, report);
  }

  function healthWorkspaces(
    workspaceName: string | null,
  ): Array<{ name: string; config: WorkspaceConfig }> {
    if (workspaceName) {
      const named = getWorkspaceByName(workspaceName);
      return named ? [named] : [];
    }
    return pollView().workspaces.filter((w) => w.config);
  }

  async function computeHealth(
    env: Environment,
    addressFilter: string | null,
    onResult?: (r: HealthResult) => void,
    workspaceName: string | null = null,
  ): Promise<HealthResult[]> {
    const workspaces = healthWorkspaces(workspaceName);
    if (workspaces.length === 0) return [];
    const catalog = readCatalog();
    const byAddress = new Map<
      string,
      { svc: ResolvedService; ws: { name: string; config: WorkspaceConfig } }
    >();
    const owners = new Map<string, string[]>();
    for (const ws of workspaces)
      for (const svc of listWorkspaceServices(ws.config, catalog, ws.name)) {
        if (!repoHasRuntime(svc.repoPath)) continue;
        if (!byAddress.has(svc.address))
          byAddress.set(svc.address, { svc, ws });
        const o = owners.get(svc.address) ?? [];
        if (!o.includes(ws.name)) owners.set(svc.address, [...o, ws.name]);
      }
    let services = [...byAddress.values()];
    if (addressFilter) {
      services = services.filter((s) => s.svc.address === addressFilter);
    }

    const entries: Array<{
      address: string;
      deps: string[];
      repo: string;
      service: string;
      label: string;
      checkType: HealthCheckType;
      target: string;
      repoPath: string;
      mode: "dev-managed" | "managed";
      isEntrypoint: boolean;
      conventional: string | null;
      openUrl: string | null;
      links: OpenLink[];
      org: string;
      expect?: Expect;
      compose: ComposeHealthTarget | null;
      container: ContainerHealthTarget | null;
      noManifest?: boolean;
      meta: Pick<HealthResult, "runs" | "target" | "focused" | "workspaces">;
    }> = [];
    const focusName = getFocusedWorkspaceName();
    let edgeDomain: string | null = null;
    let edgeOrigin: EdgeOrigin | undefined;
    try {
      const edge = readEdgeConfig();
      edgeDomain = edge.domain;
      edgeOrigin = edgeHttps(edge)
        ? { https: true, port: edge.ports?.https ?? 443 }
        : { https: false, port: edge.ports?.http ?? 80 };
    } catch {
      /* empty */
    }
    for (const { svc: resolved, ws } of services) {
      const manifest = readManifestAnyBranch(
        resolved.repoName,
        resolved.repoPath,
      );
      if (!manifest) {
        entries.push({
          address: resolved.address,
          deps: [],
          repo: resolved.repoName,
          service: resolved.subsystem,
          label: resolved.subsystem,
          checkType: "none",
          target: "",
          repoPath: resolved.repoPath,
          mode: resolved.mode,
          isEntrypoint: false,
          conventional: null,
          openUrl: null,
          links: [],
          org: orgOf(resolved.repoName, catalog),
          compose: null,
          container: null,
          noManifest: true,
          meta: {
            runs: "none",
            target: null,
            focused: ws.name === focusName,
            workspaces: owners.get(resolved.address) ?? [ws.name],
          },
        });
        continue;
      }
      const svcCfg = manifest.services?.[resolved.subsystem];
      const compose =
        env === "local"
          ? composeHealthTarget(
              manifest,
              resolved.subsystem,
              resolved.repoName,
              ws.name,
            )
          : null;
      const plan = resolveHealthCheck(
        manifest,
        resolved.subsystem,
        env,
        compose?.cmd ?? null,
      );
      const healthCfg = plan.check;
      const remote = plan.placement.runs === "remote";
      const deps = (svcCfg?.depends_on ?? []).map((rawDep) => {
        const d = depService(rawDep);
        const { repoName } = parseAddress(
          resolveDepAddress(d, catalog, ws.config, ws.name),
          catalog,
        );
        return repoName === resolved.repoName
          ? resolveDepAddress(d, catalog, ws.config, ws.name)
          : repoName;
      });
      entries.push({
        address: resolved.address,
        deps,
        repo: resolved.repoName,
        service: resolved.subsystem,
        label: plan.label ?? healthCfg?.label ?? resolved.subsystem,
        checkType: healthCfg
          ? healthCfg.type === "shell" || healthCfg.type === "container"
            ? healthCfg.type
            : "http"
          : "none",
        target: healthCfg
          ? healthCfg.type === "shell"
            ? healthCfg.cmd
            : healthCfg.type === "container"
              ? containerCheckLabel(containerTarget(healthCfg))
              : healthCfg.url
          : "",
        repoPath: resolved.repoPath,
        mode: resolved.mode,
        isEntrypoint: manifest.entrypoint === resolved.subsystem,
        conventional: (() => {
          if (healthCfg || env !== "local" || remote) return null;
          const keys = Object.keys(manifest.services ?? {});
          const isPrimary = manifest.entrypoint
            ? resolved.subsystem === manifest.entrypoint
            : keys.length === 1;
          return isPrimary ? `http://${resolved.repoName}/healthz` : null;
        })(),
        openUrl: openUrlFor({
          manifest,
          subsystem: resolved.subsystem,
          repoName: resolved.repoName,
          env,
          healthUrl: healthCfg && "url" in healthCfg ? healthCfg.url : null,
          edgeDomain,
          edgeOrigin,
        }),
        links: linksFor(manifest, resolved.subsystem, env),
        org: orgOf(resolved.repoName, catalog),
        ...(plan.expect ? { expect: plan.expect } : {}),
        compose,
        container:
          healthCfg?.type === "container" ? containerTarget(healthCfg) : null,
        meta: {
          runs: plan.placement.runs,
          target: plan.placement.target,
          focused: ws.name === focusName,
          workspaces: owners.get(resolved.address) ?? [ws.name],
        },
      });
    }

    const rank = new Map(
      graphOrder(workspaces[0]?.name).map((repo, i) => [repo, i]),
    );
    const sortedEntries = [...entries].sort((a, b) => {
      const ra = rank.get(a.repo) ?? Number.MAX_SAFE_INTEGER;
      const rb = rank.get(b.repo) ?? Number.MAX_SAFE_INTEGER;
      return ra - rb || a.address.localeCompare(b.address);
    });

    const checkEntry = async ({
      repo,
      service,
      label,
      checkType,
      target,
      repoPath,
      mode,
      isEntrypoint,
      conventional,
      meta,
      expect,
      compose,
      container,
      noManifest,
    }: (typeof sortedEntries)[number]): Promise<HealthResult> => {
      if (checkType !== "none") {
        const started = Date.now();
        const ping =
          checkType === "shell"
            ? await pingShellCheck(
                target,
                awsProfileEnv(env),
                repoPath,
                compose,
              )
            : checkType === "container" && container
              ? await pingContainerCheck(container)
              : await pingHttp(
                  target,
                  env === "local" && meta.runs !== "remote"
                    ? HEALTH_CHECK_TIMEOUT_MS
                    : HOSTED_HEALTH_CHECK_TIMEOUT_MS,
                  expect,
                );
        return {
          repo,
          service,
          label,
          ...healthCheckFields(checkType, target),
          repoPath,
          mode,
          isEntrypoint,
          ...meta,
          ms: Date.now() - started,
          ...healthTimeouts.judge(
            `${env}|${repo}|${service}|${checkType}|${target}`,
            ping,
          ),
        };
      }
      if (conventional) {
        const probe = await pingHttp(conventional);
        if (probe.ok) {
          return {
            repo,
            service,
            label,
            url: conventional,
            repoPath,
            mode,
            isEntrypoint,
            ...meta,
            ...probe,
          };
        }
      }
      return {
        repo,
        service,
        label,
        url: null,
        repoPath,
        mode,
        isEntrypoint,
        ...meta,
        ok: null,
        why: notCheckedReason({
          env,
          runs: meta.runs,
          target: meta.target,
          manifest: !noManifest,
          conventional,
        }),
      };
    };
    const late = (e: (typeof sortedEntries)[number]): HealthResult => ({
      repo: e.repo,
      service: e.service,
      label: e.label,
      ...(e.checkType !== "none"
        ? healthCheckFields(e.checkType, e.target)
        : { url: null }),
      repoPath: e.repoPath,
      mode: e.mode,
      isEntrypoint: e.isEntrypoint,
      ...e.meta,
      ms: CHECK_TIMEOUT_MS,
      ok: false,
      error: timedOutText(CHECK_TIMEOUT_MS),
    });
    const run = (e: (typeof sortedEntries)[number], idx: number) =>
      withTimeout(checkEntry(e), CHECK_TIMEOUT_MS, () => late(e)).then((r) => {
        const ranked = { ...r, openUrl: e.openUrl, links: e.links, idx };
        onResult?.(ranked);
        return ranked;
      });
    const inProcess = (e: (typeof sortedEntries)[number]) =>
      (e.checkType === "container" && !!e.container) ||
      (e.checkType === "shell" && !!e.compose && e.target === e.compose.cmd);
    const indexed = sortedEntries.map((e, idx) => ({ e, idx }));
    const results = new Array<HealthResult>(sortedEntries.length);
    await Promise.all([
      ...indexed
        .filter(({ e }) => inProcess(e))
        .map(({ e, idx }) =>
          run(e, idx).then((r) => {
            results[idx] = r;
          }),
        ),
      runCapped(
        indexed.filter(({ e }) => !inProcess(e)),
        CHECK_CONCURRENCY,
        ({ e, idx }) =>
          run(e, idx).then((r) => {
            results[idx] = r;
          }),
      ),
    ]);
    return results;
  }

  function sharedHealthRun(env: Environment, workspace: string | null) {
    const key = healthCacheKey(env, workspace);
    const inFlight = healthInFlight.get(key);
    if (inFlight) return inFlight;
    const landed: HealthResult[] = [];
    const listeners = new Set<(r: HealthResult) => void>();
    const run = computeHealth(
      env,
      null,
      (r) => {
        landed.push(r);
        for (const l of listeners)
          try {
            l(r);
          } catch {
            /* empty */
          }
      },
      workspace,
    )
      .then((results) => {
        healthCache.set(key, { results, at: Date.now() });
        return results;
      })
      .finally(() => healthInFlight.delete(key));
    const shared = { run, landed, listeners };
    healthInFlight.set(key, shared);
    return shared;
  }

  if (pathname === "/api/health") {
    const forViewer = healthForViewer(req.headers.host);
    const env = (url.searchParams.get("env") ?? "local") as Environment;
    const addressFilter = url.searchParams.get("address");
    const wsParam = url.searchParams.get("workspace");
    if (wsParam && !getWorkspaceByName(wsParam))
      return send400(res, `unknown project "${wsParam}"`);
    if (addressFilter) {
      return sendJson(
        res,
        (await computeHealth(env, addressFilter, undefined, wsParam)).map(
          forViewer,
        ),
      );
    }
    const refresh = url.searchParams.get("refresh") === "1";
    const cacheKey = healthCacheKey(env, wsParam);
    const hit = refresh ? null : healthCache.get(cacheKey);
    const ttl = healthCacheTtlMs(url.searchParams.get("hidden") === "1");
    if (hit && Date.now() - hit.at < ttl) {
      return sendJson(res, hit.results.map(forViewer));
    }
    return sendJson(
      res,
      (await sharedHealthRun(env, wsParam).run).map(forViewer),
    );
  }

  if (pathname === "/api/health/stream") {
    const forViewer = healthForViewer(req.headers.host);
    const env = (url.searchParams.get("env") ?? "local") as Environment;
    const wsParam = url.searchParams.get("workspace");
    if (wsParam && !getWorkspaceByName(wsParam))
      return send400(res, `unknown project "${wsParam}"`);
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    const send = (o: unknown): void => {
      res.write(`data: ${JSON.stringify(o)}\n\n`);
    };

    const refresh = url.searchParams.get("refresh") === "1";
    const cacheKey = healthCacheKey(env, wsParam);
    const hit = refresh ? null : healthCache.get(cacheKey);
    const ttl = healthCacheTtlMs(url.searchParams.get("hidden") === "1");
    if (hit && Date.now() - hit.at < ttl) {
      for (const r of hit.results)
        send({ type: "result", result: forViewer(r) });
      send({ type: "done", cached: true });
      res.end();
      return;
    }

    try {
      const shared = sharedHealthRun(env, wsParam);
      const forward = (r: HealthResult): void =>
        send({ type: "result", result: forViewer(r) });
      for (const r of shared.landed) forward(r);
      shared.listeners.add(forward);
      try {
        await shared.run;
      } finally {
        shared.listeners.delete(forward);
      }
      send({ type: "done", cached: false });
    } catch (e) {
      send({ type: "error", error: (e as Error).message });
    }
    res.end();
    return;
  }

  if (pathname === "/api/services") {
    const env = (url.searchParams.get("env") ?? "local") as Environment;
    const wsOverride = url.searchParams.get("workspace") ?? null;
    return sendJson(
      res,
      await servicesCache.get(
        `${env}|${wsOverride ?? `*:${scopeKey(scopeView())}`}`,
        () => buildServicesList(env, wsOverride),
        url.searchParams.get("refresh") === "1",
      ),
    );
  }

  if (pathname === "/api/service/exec") {
    if (!readMethodOnly(req, res)) return;
    const repoName = url.searchParams.get("repo");
    const svcName = url.searchParams.get("service");
    const cmdName = url.searchParams.get("cmd");
    const env = (url.searchParams.get("env") ?? "local") as Environment;

    if (!repoName || !svcName || !cmdName)
      return send400(res, "repo, service, and cmd are required");
    const checkedFocus = url.searchParams.get("workspace")
      ? undefined
      : getActiveWorkspace()?.name;
    if (!url.searchParams.get("workspace")) {
      const why = agentFocusRefusal(
        req,
        checkedFocus,
        "this runs a service of",
      );
      if (why)
        return sendJson(
          res,
          { ok: false, code: "agent_forbidden", error: why },
          403,
        );
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    const emit = watchSudo((obj: unknown): void => {
      res.write(`data: ${JSON.stringify(obj)}\n\n`);
    }, `${repoName}/${svcName} ${cmdName}`);
    const fail = (msg: string): void => {
      recordAction(
        auditActorOf(req),
        {
          verb: "exec",
          detail: `${repoName}/${svcName} ${cmdName} (${env})`,
          outcome: "refused",
          reason: msg,
        },
        principalOf(req),
      );
      emit({ type: "error", text: msg });
      emit({ type: "done", exitCode: 1, duration: 0 });
      res.end();
    };

    const wsParam = url.searchParams.get("workspace");
    if (wsParam && !isWorkspaceActive(wsParam)) {
      return fail(`Project "${wsParam}" is not active — activate it first`);
    }

    let repoPath: string | undefined;
    let cmdDef:
      | string
      | { cmd: string; detachable?: boolean; interactive?: boolean }
      | undefined;

    const resolved =
      resolveService(`${repoName}/${svcName}`, wsParam ?? checkedFocus) ??
      resolveService(repoName, wsParam ?? checkedFocus);
    if (resolved) {
      repoPath = resolved.repoPath;
      const manifest = readManifest(repoPath);
      const refusal = placementRefusal(
        `${repoName}/${svcName}`,
        servicePlacement(manifest, resolved.subsystem, env),
        (e) => isProductionEnv(e),
        cmdName,
      );
      if (refusal) return fail(refusal);
      if (manifest) {
        cmdDef = declaredCommand(
          manifest.services?.[resolved.subsystem]?.commands,
          env,
          cmdName,
        );
      }
      if (env === "local" && isLifecycleExecCmd(cmdName)) {
        if (cmdDef && isInteractiveServiceCommand(cmdDef))
          return fail(
            `"${cmdName}" requires an interactive terminal (HITL).\n` +
              `Run in your terminal:\n  ${product().cli} ${cmdName} ${resolved.address}`,
          );
        const execId = shortRunId();
        const execDesc = `${repoName}/${svcName} ${cmdName} (${env})`;
        const execActor = auditActorOf(req);
        recordAction(
          execActor,
          {
            verb: "exec",
            detail: `${execDesc} [${execId}]`,
          },
          principalOf(req),
        );
        prewarmSudo();
        void streamLifecycleExec(
          {
            resolved,
            cmd: cmdName,
            workspace: wsParam ?? undefined,
            env: { E2E_ENVIRONMENT: env, ...getSudoEnv() },
            emit: (e) => {
              if (e.type === "line" && typeof e.text === "string")
                mirrorLine(execId, e.text);
              emit(e);
            },
            end: () => res.end(),
            onClientClose: (fn) => res.on("close", fn),
            onExit: (exitCode, duration) => {
              serverLog(
                `■ exec ${execDesc} · exit=${exitCode} · ${formatDuration(duration)} [${execId}]${actorSuffix(execActor)}`,
                "lifecycle",
                execActor ? actorLabel(execActor) : undefined,
              );
              recordInvocation({
                command: "service.exec",
                surface: "ux",
                durationMs: duration,
                exit: exitCode,
                extra: { action: cmdName, env },
              });
            },
          },
          {
            run: runServiceCommand,
            health: (r) => checkServiceHealth(r, "local"),
            secretEnv: (address, cmd, workspace) =>
              prepareServiceSecretEnv(address, cmd, workspace),
          },
        );
        return;
      }
    }

    if (!cmdDef) {
      const repos = discoverRepos();
      const repo = repos.find((r) => r.repoName === repoName);
      repoPath = repo?.repoPath;
      const refusal = repo
        ? placementRefusal(
            `${repoName}/${svcName}`,
            servicePlacement(repo.manifest, svcName, env),
            (e) => isProductionEnv(e),
            cmdName,
          )
        : null;
      if (refusal) return fail(refusal);
      cmdDef = declaredCommand(
        repo?.manifest.services?.[svcName]?.commands,
        env,
        cmdName,
      );
    }

    if (!cmdDef || !repoPath) {
      if (
        resolved &&
        resolved.mode === "managed" &&
        !fs.existsSync(resolved.repoPath)
      ) {
        return fail(
          `${repoName} is not cloned yet — run Sync (or ⋮ → clone now) to clone it into ` +
            `${product().servicesDir}/, then retry "${cmdName}".`,
        );
      }
      const ws = getActiveWorkspace();
      return fail(
        `Command "${cmdName}" not found for ${repoName}/${svcName} in env "${env}".` +
          (!ws ? " No active project." : ` Active project: ${ws.name}.`) +
          ` resolved=${JSON.stringify(resolved ?? null)}`,
      );
    }

    const cmdString = rewriteLegacyOpctlKillCommandForContainer(
      cmdName,
      typeof cmdDef === "string" ? cmdDef : cmdDef.cmd,
      repoName,
      (line) => emit({ type: "line", text: line }),
    );
    const detached = shouldDetachServiceCommand(cmdName, cmdDef);
    const interactive = isInteractiveServiceCommand(cmdDef);

    if (interactive) {
      return fail(
        `"${cmdName}" requires an interactive terminal (HITL).\n` +
          `Run in your terminal:\n  cd ${repoPath}\n  ${cmdString}`,
      );
    }

    const startTime = Date.now();
    emit({ type: "cmd", text: `$ ${cmdString}`, detached });

    const execId = shortRunId();
    const execDesc = `${repoName}/${svcName} ${cmdName} (${env})`;
    const execActor = auditActorOf(req);
    recordAction(
      execActor,
      {
        verb: "exec",
        detail: `${execDesc} [${execId}]`,
      },
      principalOf(req),
    );

    const logPath = detached ? getServiceLogPath(repoName, svcName) : undefined;
    if (logPath) emit({ type: "line", text: `→ log: ${logPath}` });

    let active = true;

    prewarmSudo();
    const svcProc = spawnStreaming(
      cmdString,
      [],
      { ...process.env, E2E_ENVIRONMENT: env, ...getSudoEnv() },
      (line) => {
        mirrorLine(execId, line);
        emit({ type: "line", text: line });
      },
      (exitCode) => {
        if (!active) return;
        const duration = Date.now() - startTime;
        serverLog(
          `■ exec ${execDesc} · exit=${exitCode} · ${formatDuration(duration)} [${execId}]${actorSuffix(execActor)}`,
          "lifecycle",
          execActor ? actorLabel(execActor) : undefined,
        );
        recordInvocation({
          command: "service.exec",
          surface: "ux",
          durationMs: duration,
          exit: exitCode,
          extra: {
            action: [
              "up",
              "down",
              "restart",
              "setup",
              "build",
              "logs",
            ].includes(cmdName)
              ? cmdName
              : "other",
            env,
          },
        });
        if (cmdName === "down" && exitCode === 0) {
          unregisterDaemon(resolved?.address ?? `${repoName}/${svcName}`);
        }
        if (exitCode !== 0)
          emit({ type: "error", text: `Command failed (exit ${exitCode})` });
        emit({ type: "done", exitCode, duration });
        res.end();
      },
      repoPath,
      detached,
      logPath,
      detached
        ? (exitCode) => {
            if (!active) return;
            emit({
              type: "service-exited",
              exitCode,
              repoName,
              subsystem: svcName,
            });
          }
        : undefined,
    );

    if (detached) {
      emit({ type: "started", detached: true });
      res.on("close", () => {
        active = false;
        try {
          svcProc.kill();
        } catch {
          /* empty */
        }
      });
    }
    return;
  }

  if (pathname === "/api/service/logs") {
    if (!readMethodOnly(req, res)) return;
    const repoName = url.searchParams.get("repo");
    const svcName = url.searchParams.get("service");
    const env = (url.searchParams.get("env") ?? "local") as Environment;

    if (!repoName || !svcName)
      return send400(res, "repo and service are required");
    {
      const why = agentRepoRefusal(req, [repoName]);
      if (why)
        return sendJson(
          res,
          { ok: false, code: "agent_forbidden", error: why },
          403,
        );
    }

    const repos = discoverRepos();
    const repo = repos.find((r) => r.repoName === repoName);
    const logSource = repo?.manifest.services?.[svcName]?.logs?.[env] as
      | LogSource
      | undefined;

    if (!logSource) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end(
        `No log source configured for ${repoName}/${svcName} in env "${env}"`,
      );
      return;
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    const emit = (obj: unknown): void => {
      res.write(`data: ${JSON.stringify(obj)}\n\n`);
    };

    if (logSource.type === "process") {
      emit({
        type: "error",
        text: "process logs: attach to a running process is not yet supported",
      });
      res.end();
      return;
    }

    if (logSource.type === "shell") {
      emit({ type: "cmd", text: `$ ${logSource.cmd}` });

      let active = true;
      const lineBuffer: string[] = [];
      let confirmed = false;
      let quickTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
        quickTimer = null;
        confirmed = true;
        for (const line of lineBuffer) emit({ type: "line", text: line });
        lineBuffer.length = 0;
      }, DAEMON_QUICK_EXIT_MS);

      const proc = testRunner.spawnStreaming(
        logSource.cmd,
        [],
        { ...process.env },
        (line) => {
          if (confirmed) {
            emit({ type: "line", text: line });
          } else {
            lineBuffer.push(line);
          }
        },
        (exitCode) => {
          if (!active) return;
          if (quickTimer !== null) {
            clearTimeout(quickTimer);
            quickTimer = null;
            lineBuffer.length = 0;
            emit({
              type: "line",
              text: `No running log stream for ${repoName}/${svcName}; the service may be down.`,
            });
          } else if (exitCode !== 0) {
            emit({
              type: "line",
              text: `── log stream exited (${exitCode}) ──`,
            });
          }
          emit({ type: "done", exitCode, duration: 0 });
          res.end();
        },
        repo?.repoPath,
        true,
      );

      res.on("close", () => {
        active = false;
        if (quickTimer !== null) {
          clearTimeout(quickTimer);
          quickTimer = null;
        }
        try {
          proc.kill("SIGTERM");
        } catch {
          /* empty */
        }
      });
      return;
    }

    if (logSource.type === "cloudwatch") {
      const region =
        logSource.region ?? process.env.AWS_DEFAULT_REGION ?? "us-east-1";
      const profile = loadAwsProfiles()[env];
      const args = [
        "logs",
        "tail",
        logSource.logGroup,
        "--follow",
        "--region",
        region,
      ];
      if (logSource.logStream)
        args.push("--log-stream-name-prefix", logSource.logStream);
      if (profile) args.push("--profile", profile);

      emit({ type: "cmd", text: `$ aws ${args.join(" ")}` });

      const AUTH_KEYWORDS = [
        "session has expired",
        "reauthenticate",
        "aws login",
        "aws sso login",
        "not authorized",
        "invalid token",
        "ExpiredToken",
        "NoCredentialsError",
      ];
      let authRequired = false;

      const awsEnv = { ...process.env };
      if (profile) {
        delete awsEnv.AWS_ACCESS_KEY_ID;
        delete awsEnv.AWS_SECRET_ACCESS_KEY;
        delete awsEnv.AWS_SESSION_TOKEN;
        delete awsEnv.AWS_SECURITY_TOKEN;
        delete awsEnv.AWS_PROFILE;
        delete awsEnv.AWS_DEFAULT_PROFILE;
      }

      const proc = testRunner.spawnStreaming(
        "aws",
        args,
        awsEnv,
        (line) => {
          const lower = line.toLowerCase();
          if (AUTH_KEYWORDS.some((k) => lower.includes(k.toLowerCase())))
            authRequired = true;
          emit({ type: "line", text: line });
        },
        (exitCode) => {
          emit({
            type: "done",
            exitCode,
            duration: 0,
            authRequired: authRequired && exitCode !== 0,
          });
          res.end();
        },
        undefined,
        true,
      );

      res.on("close", () => {
        try {
          proc.kill("SIGTERM");
        } catch {
          /* empty */
        }
      });
      return;
    }

    emit({
      type: "error",
      text: `Unsupported log source type: ${(logSource as LogSource).type}`,
    });
    res.end();
    return;
  }

  if (pathname === "/api/runs/last") {
    return sendJson(res, {
      repos: lastRunsByRepo(getStateDir(), LIVE_RUNS),
    });
  }

  if (pathname === "/api/service/daemons") {
    await startupPrune;
    const daemons = listDaemons().map((d) => ({
      address: d.address,
      repoName: d.repoName,
      subsystem: d.subsystem,
      repoPath: d.repoPath,
      branch: d.branch ?? null,
      workspaces: d.workspaces ?? [],
      logPath: d.logPath,
      startedAt: d.startedAt.toISOString(),
    }));
    return sendJson(res, daemons);
  }

  if (pathname === "/api/service/history") {
    if (!readMethodOnly(req, res)) return;
    if (!isLocalEnabled()) {
      res.writeHead(403);
      res.end("local-dev is disabled");
      return;
    }
    const repoName = url.searchParams.get("repo");
    const svcName = url.searchParams.get("service");
    const env = url.searchParams.get("env") ?? "local";
    const cursor = url.searchParams.get("cursor") || null;
    const limit = Math.min(
      Math.max(
        parseInt(url.searchParams.get("limit") ?? "2000", 10) || 2000,
        1,
      ),
      10_000,
    );
    if (!repoName || !svcName)
      return send400(res, "repo and service are required");
    {
      const why = agentRepoRefusal(req, [repoName]);
      if (why)
        return sendJson(
          res,
          { ok: false, code: "agent_forbidden", error: why },
          403,
        );
    }
    if (!isSafeServiceName(repoName) || !isSafeServiceName(svcName))
      return send400(res, "invalid repo/service name");
    try {
      const source = await resolveHistorySource(
        repoName,
        svcName,
        env,
        url.searchParams.get("workspace"),
      );
      if (source.kind === "unsupported")
        return sendJson(res, {
          unsupported: true,
          reason: source.reason,
          ...(source.t ? { t: source.t } : {}),
        });
      const snapshot = await ensureSnapshot(source);
      if (!snapshot)
        return sendJson(res, {
          unsupported: true,
          reason: "could not snapshot the container log",
          t: { key: "lg.why.noSnapshot" },
        });
      return sendJson(res, readPageBefore(snapshot, cursor, limit));
    } catch (e) {
      return send400(res, (e as Error).message);
    }
  }

  if (pathname === "/api/logs/search") {
    if (!readMethodOnly(req, res)) return;
    if (!isLocalEnabled()) {
      res.writeHead(403);
      res.end("local-dev is disabled");
      return;
    }
    const q = url.searchParams.get("q") ?? "";
    const env = url.searchParams.get("env") ?? "local";
    const targets = (url.searchParams.get("targets") ?? "")
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 40)
      .map((t) => {
        const slash = t.lastIndexOf("/");
        return { repo: t.slice(0, slash), service: t.slice(slash + 1) };
      })
      .filter(
        (t) =>
          t.repo &&
          t.service &&
          isSafeServiceName(t.repo) &&
          isSafeServiceName(t.service),
      );
    if (q.trim().length < 2) return send400(res, "q must be at least 2 chars");
    if (targets.length === 0) return send400(res, "targets required");
    {
      const why = agentRepoRefusal(
        req,
        targets.map((t) => t.repo),
      );
      if (why)
        return sendJson(
          res,
          { ok: false, code: "agent_forbidden", error: why },
          403,
        );
    }
    const project = url.searchParams.get("workspace");
    void Promise.all(
      targets.map((t) => searchSystemHistory(t, q, env, project)),
    ).then((results) => sendJson(res, { q, results }));
    return;
  }

  if (pathname === "/api/service/taillog") {
    if (!readMethodOnly(req, res)) return;
    const repoName = url.searchParams.get("repo");
    const svcName = url.searchParams.get("service");
    if (!repoName || !svcName)
      return send400(res, "repo and service are required");
    {
      const why = agentRepoRefusal(req, [repoName]);
      if (why)
        return sendJson(
          res,
          { ok: false, code: "agent_forbidden", error: why },
          403,
        );
    }
    if (!isSafeServiceName(repoName) || !isSafeServiceName(svcName))
      return send400(res, "invalid repo/service name");

    const tailFound = resolveServiceInProjects(
      [repoName, `${repoName}/${svcName}`],
      url.searchParams.get("workspace"),
    );
    if (tailFound.error) return send400(res, tailFound.error);
    const tailResolved = tailFound.resolved;
    const tailManifest = tailResolved
      ? readManifest(tailResolved.repoPath)
      : null;
    const tailSubsystem = tailManifest?.services?.[svcName]
      ? svcName
      : (tailResolved?.subsystem ?? svcName);
    const logSource = tailManifest?.services?.[tailSubsystem]?.logs?.[
      "local"
    ] as LogSource | undefined;

    const daemonLogPath = getServiceLogPath(repoName, svcName);
    const [tailCmd, tailArgs] = tailArgv(daemonLogPath, LIVE_TAIL_LINES);

    const manifestCmd =
      logSource?.type === "shell" && logSource.cmd ? logSource.cmd : null;
    const manifestCwd = manifestCmd ? tailResolved?.repoPath : undefined;

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    let active = true;
    const emit = (obj: unknown): void => {
      if (!active) return;
      res.write(`data: ${JSON.stringify(obj)}\n\n`);
    };

    const QUICK_EXIT_MS = DAEMON_QUICK_EXIT_MS;
    const RETRY_DELAY_MS = DAEMON_RETRY_DELAY_MS;
    const MAX_RETRIES = 12;

    let currentProc: ReturnType<typeof spawnStreaming> | null = null;
    let retryCount = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const startDockerFallback = async (): Promise<boolean> => {
      const container = await findServiceContainerAsync(
        repoName,
        tailResolved?.repoPath,
        tailSubsystem,
      );
      if (!active) return true;
      if (!container) return false;
      emit({
        type: "line",
        text: `── streaming container logs: ${container} ──`,
      });
      currentProc = spawnStreaming(
        "docker",
        ["logs", "-f", "--tail", String(LIVE_TAIL_LINES), container],
        { ...process.env },
        (line) => emit({ type: "line", text: line }),
        (exitCode) => {
          if (!active) return;
          emit({
            type: "line",
            text: `── container log stream ended (${exitCode}) ──`,
          });
          res.end();
        },
        undefined,
        true,
      );
      return true;
    };

    const startDaemonFileFallback = (): void => {
      emit({
        type: "line",
        text: "── container log unavailable — watching startup log ──",
      });
      currentProc = spawnStreaming(
        tailCmd,
        tailArgs,
        { ...process.env },
        (line) => emit({ type: "line", text: line }),
        () => {
          if (active) res.end();
        },
        undefined,
        true,
      );
    };

    const startFallback = async (): Promise<void> => {
      if (await startDockerFallback()) return;
      startDaemonFileFallback();
    };

    const tryManifestCmd = (): void => {
      const lineBuffer: string[] = [];
      let confirmed = false;

      let quickTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
        quickTimer = null;
        confirmed = true;
        for (const line of lineBuffer) emit({ type: "line", text: line });
        lineBuffer.length = 0;
      }, QUICK_EXIT_MS);

      currentProc = spawnStreaming(
        manifestCmd!,
        [],
        { ...process.env },
        (line) => {
          if (confirmed) {
            emit({ type: "line", text: line });
          } else {
            lineBuffer.push(line);
          }
        },
        (exitCode) => {
          if (!active) return;
          if (quickTimer !== null) {
            clearTimeout(quickTimer);
            quickTimer = null;
            lineBuffer.length = 0;
            void startDockerFallback().then(async (streaming) => {
              if (streaming) {
                /* empty */
              } else if (fs.existsSync(daemonLogPath)) {
                startDaemonFileFallback();
              } else if (retryCount < MAX_RETRIES) {
                retryCount++;
                retryTimer = setTimeout(() => {
                  retryTimer = null;
                  if (active) tryManifestCmd();
                }, RETRY_DELAY_MS);
              } else {
                await startFallback();
              }
            });
          } else if (exitCode !== 0) {
            emit({
              type: "line",
              text: `── log stream exited (${exitCode}) ──`,
            });
            res.end();
          } else {
            res.end();
          }
        },
        manifestCwd,
        true,
      );
    };

    if (manifestCmd) {
      tryManifestCmd();
    } else {
      void startFallback();
    }

    res.on("close", () => {
      active = false;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      try {
        currentProc?.kill("SIGTERM");
      } catch {
        /* empty */
      }
    });
    return;
  }

  if (pathname === "/api/run") {
    if (!readMethodOnly(req, res)) return;
    const runFocus = getActiveWorkspace()?.name;
    const runWhy = agentFocusRefusal(req, runFocus, "this tests");
    if (runWhy)
      return sendJson(
        res,
        { ok: false, code: "agent_forbidden", error: runWhy },
        403,
      );
    const pillar = url.searchParams.get("pillar") as Pillar | null;
    const modules = url.searchParams.getAll("module").filter(Boolean);
    const env = (url.searchParams.get("env") ?? "local") as Environment;
    const baseApiUrl = url.searchParams.get("baseApiUrl") ?? undefined;
    const useLocalCheckout = url.searchParams.get("useLocalCheckout") === "1";
    const modeParam = url.searchParams.get("mode");
    const securityMode =
      modeParam === "api" || modeParam === "full" ? modeParam : "baseline";
    const optsRaw = url.searchParams.get("opts");
    let opts: Record<string, Record<string, unknown>> = {};
    if (optsRaw) {
      try {
        const parsed = JSON.parse(optsRaw);
        if (parsed && typeof parsed === "object") {
          opts = parsed as Record<string, Record<string, unknown>>;
        }
      } catch {
        /* empty */
      }
    }

    if (!pillar) return send400(res, "pillar required");
    const badModule = modules.find(
      (m) => !SAFE_MODULE_RE.test(m) || m.split("/").includes(".."),
    );
    if (badModule !== undefined)
      return send400(
        res,
        `module ${JSON.stringify(badModule.slice(0, 80))} is not a module name`,
      );

    let moduleEnv: Record<string, Record<string, string>> | undefined;
    if (pillar === "performance") {
      moduleEnv = {};
      try {
        const perfModules = await moduleScanner.scanModules("performance");
        const targetNames =
          modules.length > 0 ? modules : perfModules.map((m) => m.name);
        for (const m of perfModules) {
          if (!targetNames.includes(m.name)) continue;
          const fields = m.optionalFields ?? [];
          if (fields.length === 0) continue;
          const values = (opts[m.name] ?? {}) as Record<
            string,
            string | number | boolean | undefined
          >;
          const env = resolveFieldEnv(fields, values);
          if (Object.keys(env).length > 0) moduleEnv[m.name] = env;
        }
      } catch (err) {
        serverLog(`  ⚠ /api/run optionalFields: ${(err as Error).message}`);
      }
    }

    const moved = agentFocusMoved(req, runFocus, getActiveWorkspace()?.name);
    if (moved)
      return sendJson(
        res,
        { ok: false, code: "focus_changed", error: moved },
        409,
      );
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    const emit = (obj: unknown): void => {
      res.write(`data: ${JSON.stringify(obj)}\n\n`);
    };

    const steps = testRunner.buildCommand({
      pillar,
      environment: env,
      modules,
      baseApiUrl,
      useLocalCheckout,
      moduleEnv,
      securityMode,
    });

    if (steps.length === 0) {
      emit({
        type: "error",
        text: `No command configured for pillar: ${pillar}`,
      });
      res.end();
      return;
    }

    let runSources: TestSource[] = [];
    if (
      pillar === "synthetic" ||
      pillar === "smoke" ||
      pillar === "journeys" ||
      pillar === "security"
    ) {
      try {
        const sources = await collectTestSources(pillar);
        runSources = sources;
        if (sources.length === 0) {
          emit({ type: "line", text: `→ source: (no repos discovered)` });
        } else {
          for (const s of sources) {
            emit({ type: "line", text: `→ source: ${formatSourceLine(s)}` });
          }
        }
      } catch (err) {
        emit({
          type: "line",
          text: `→ source: (resolution failed: ${(err as Error).message})`,
        });
      }
    }

    const runId = shortRunId();
    const modDesc = modules.length ? modules.join(",") : "all";
    const runDesc = `${pillar}/${env} · modules=${modDesc}`;
    const runActor = auditActorOf(req);
    recordAction(
      runActor,
      { verb: "run", detail: `${runDesc} [${runId}]` },
      principalOf(req),
    );
    for (const s of runSources) {
      serverLog(`  source: ${formatSourceLine(s)} [${runId}]`, "lifecycle");
    }

    const startTime = Date.now();
    let overallExit = 0;
    const tested = await reposOfRun(String(pillar), String(env), modules, {
      pillarSources: (p) =>
        testSourceRepos(p as SourcePillar).map((x) => x.repoName),
      suiteRepos: (e, only) =>
        planSuites(listServicesWithManifests(), e as Environment, only).run.map(
          (x) => x.repo,
        ),
      perfModules: async () =>
        (await moduleScanner.scanModules("performance")).map((m) => m.name),
      repoNames: () => discoverRepos().map((r) => r.repoName),
    });
    LIVE_RUNS.add(runId);
    recordRunStart(getStateDir(), {
      id: runId,
      pillar: String(pillar),
      env: String(env),
      repos: tested,
    });
    let recorded = false;

    const finishLifecycle = (exitCode: number, note?: string): void => {
      if (!recorded) {
        recorded = true;
        LIVE_RUNS.delete(runId);
        recordRunEnd(getStateDir(), runId, exitCode);
      }
      const dur = formatDuration(Date.now() - startTime);
      const extra = note ? ` · ${note}` : "";
      serverLog(
        `■ run ${runDesc} · exit=${exitCode} · ${dur}${extra} [${runId}]${actorSuffix(runActor)}`,
        "lifecycle",
        runActor ? actorLabel(runActor) : undefined,
      );
      recordInvocation({
        command: "test.run",
        surface: "ux",
        durationMs: Date.now() - startTime,
        exit: exitCode,
        extra: {
          pillar: String(pillar),
          env: String(env),
          modules: modules.length,
        },
      });
    };

    const oldKind = oldKindWarning(pillar);
    if (oldKind) emit({ type: "line", text: oldKind });

    const runStep = (i: number): void => {
      if (i >= steps.length) {
        const done = getRunDonePayload({
          pillar,
          exitCode: overallExit,
          duration: Date.now() - startTime,
          rootDir: ROOT,
        });
        finishLifecycle(done.exitCode);
        emit(done);
        res.end();
        return;
      }

      const step = steps[i];
      emit({ type: "cmd", text: `$ ${step.command} ${step.args.join(" ")}` });

      testRunner.spawnStreaming(
        step.command,
        step.args,
        step.env,
        (line) => {
          mirrorLine(runId, line);
          emit({ type: "line", text: line });
        },
        (exitCode, signal) => {
          if (exitCode !== 0 || signal) {
            if (overallExit === 0) {
              overallExit = exitCode;
            }
            const done = getRunDonePayload({
              pillar,
              exitCode,
              duration: Date.now() - startTime,
              rootDir: ROOT,
              signal,
            });
            if (!step.continueOnFailure || done.cancelled) {
              emit({
                type: "error",
                text: `Step "${step.label}" ${done.cancelled ? "was cancelled" : done.nothingRan ? "ran nothing" : "failed"} (exit ${exitCode}) — aborting`,
              });
              finishLifecycle(
                done.exitCode,
                `step "${step.label}" ${done.verdict}`,
              );
              emit(done);
              res.end();
              return;
            }
          }
          runStep(i + 1);
        },
      );
    };

    runStep(0);
    return;
  }

  if (pathname === "/api/aws/login") {
    if (!readMethodOnly(req, res)) return;
    const env = (url.searchParams.get("env") ?? "local") as Environment;
    const profiles = loadAwsProfiles();
    const profile = profiles[env];

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    const emit = (obj: unknown): void => {
      res.write(`data: ${JSON.stringify(obj)}\n\n`);
    };

    if (!profile) {
      emit({
        type: "error",
        text: `No AWS profile configured for env "${env}". Run: make aws-configure`,
      });
      emit({ type: "done", exitCode: 1, duration: 0 });
      res.end();
      return;
    }

    const args = ["sso", "login", "--profile", profile];
    emit({ type: "cmd", text: `$ aws ${args.join(" ")}` });

    const proc = testRunner.spawnStreaming(
      "aws",
      args,
      { ...process.env },
      (line) => emit({ type: "line", text: line }),
      (exitCode) => {
        emit({ type: "done", exitCode, duration: 0 });
        res.end();
      },
      undefined,
      false,
    );

    res.on("close", () => {
      try {
        proc.kill("SIGTERM");
      } catch {
        /* empty */
      }
    });
    return;
  }

  if (pathname === "/api/catalog") {
    return sendJson(res, readCatalog());
  }

  if (pathname === `/api/${product().cli}/config` && req.method === "GET") {
    const config = readDenConfig();
    return sendJson(res, {
      ...config,
      org: readOrgView(),
      default_org: config.github_org?.trim() || null,
    });
  }

  if (pathname === "/api/session" && req.method === "GET") {
    if (!sessionRequestAllowed(req, GUARD))
      return sendJson(
        res,
        {
          ok: false,
          error: "same-origin callers only",
          code: "origin_rejected",
        },
        403,
      );
    res.setHeader("Cache-Control", "no-store");
    const g = guard.ok ? guard : null;
    if (g?.principal?.kind === "agent")
      return sendJson(res, {
        csrf: null,
        actor: g.principal.actor,
        signedIn: false,
      });
    if (
      g?.session &&
      g.principal?.kind === "person-browser" &&
      g.principal.view
    ) {
      const rec = webSessions.list().find((x) => x.key === g.session!.key);
      const minutes = webAuthNow().agentViewMinutes;
      return sendJson(res, {
        csrf: g.session.csrf,
        actor: g.principal.view.agent,
        signedIn: true,
        view: {
          agent: g.principal.view.agent,
          readOnly: true,
          ...(rec
            ? {
                endsAt: new Date(
                  rec.createdAt + minutes * 60_000,
                ).toISOString(),
              }
            : {}),
        },
        identity: { kind: "device", via: "agent-view" },
      });
    }
    if (g?.session) {
      const rec = webSessions.list().find((x) => x.key === g.session!.key);
      const named =
        rec?.via === "fixture" && testInstallNow()
          ? webAuthNow().fixturePerson
          : undefined;
      const github = rec?.via === "github" && !!rec.login;
      const name = github ? githubSessionName(rec) : undefined;
      return sendJson(res, {
        csrf: g.session.csrf,
        actor: "person-browser",
        signedIn: true,
        identity: named
          ? {
              kind: "github",
              via: "fixture",
              login: named.login,
              name: named.name,
            }
          : !github && !g.beyond
            ? localIdentity()
            : {
                kind: github ? "github" : "device",
                via: rec?.via ?? "link",
                ...(github ? { login: rec.login } : {}),
                ...(name ? { name } : {}),
              },
        ...(url.searchParams.get("welcome") === "1" &&
        webSessions.takeWelcome(g.session.key)
          ? {
              justSignedIn: true,
              product: product().title,
              machine: machineName(),
            }
          : {}),
      });
    }
    return sendJson(res, {
      csrf: null,
      actor: null,
      signedIn: false,
      reason: `Sign in to make changes here: run \`${product().cli} web up\` (it opens a one-time sign-in link), or open /signin.`,
      signin: `/signin?next=${encodeURIComponent("/")}`,
      github: githubSignin(),
    });
  }
  if (pathname === "/api/session/logout" && req.method === "POST") {
    const g = guard.ok ? guard : null;
    const https = httpsOf(req, g?.via ?? null);
    const named = g?.session ?? g?.ending ?? null;
    const ended = named ? webSessions.end(named.key) : false;
    if (named) closeSessionSockets([named.key]);
    res.setHeader("Set-Cookie", logoutCookies(PORT, https, g?.session?.via));
    return sendJson(res, { ok: true, ended });
  }
  if (pathname === "/api/web/sessions" && req.method === "GET") {
    const mine = guard.ok ? guard.session?.key : undefined;
    return sendJson(res, {
      sessions: webSessions.list().map((x) => ({
        id: sessionIdPrefix(x.key),
        createdAt: new Date(x.createdAt).toISOString(),
        lastSeenAt: new Date(x.lastSeenAt).toISOString(),
        userAgent: x.userAgent,
        host: x.host,
        name: deviceName(x.userAgent),
        via: x.via ?? "link",
        ...(x.login ? { login: x.login } : {}),
        ...(x.via === "agent-view" && x.agent ? { agent: x.agent } : {}),
        ...(x.client ? { client: x.client } : {}),
        ...(x.key === mine ? { current: true } : {}),
      })),
    });
  }
  if (pathname === "/api/web/logout" && req.method === "POST") {
    let body: { id?: unknown; rotate?: unknown } = {};
    try {
      body = (JSON.parse((await readBody(req)) || "{}") ?? {}) as typeof body;
    } catch {
      return send400(res, "the body must be JSON: { id?, rotate? }");
    }
    if (body.id !== undefined && typeof body.id !== "string")
      return send400(res, "id must be a session id prefix");
    try {
      const endedKeys =
        typeof body.id === "string"
          ? [webSessions.endByPrefix(body.id).key]
          : webSessions.list().map((x) => x.key);
      if (typeof body.id !== "string") webSessions.endAll();
      closeSessionSockets(endedKeys);
      const ended = endedKeys.map(sessionIdPrefix);
      const rotated = body.rotate === true;
      let agentTokens = 0;
      if (rotated) {
        rotateWebSecret();
        agentTokens = revokeAllActorTokens(getStateDir());
      }
      return sendJson(res, {
        ok: true,
        ended,
        rotated,
        ...(rotated ? { agentTokens } : {}),
      });
    } catch (e) {
      return sendJson(
        res,
        { ok: false, error: (e as Error).message, code: "not_found" },
        404,
      );
    }
  }

  if (pathname === "/api/server-info" && req.method === "GET") {
    const { stale, scanned } = computeStale();
    const engine = engineCheck();
    return sendJson(res, {
      pid: process.pid,
      port: PORT,
      version: ENGINE.loaded.version ?? engineVersion() ?? null,
      loaded: engine.loaded,
      onDisk: engine.onDisk,
      engineStale: engine.stale,
      root: ROOT,
      product: product().name,
      launchd: launchdSession(),
      startedAt: new Date(SERVER_STARTED_AT).toISOString(),
      uptimeMs: Date.now() - SERVER_STARTED_AT,
      stale,
      scanned,
      fresh: await freshDen(),
      restartWaitSeconds: restartWaitSeconds(),
      edgeSettled: !EDGE_TRUST.starting,
    });
  }

  if (pathname === "/api/web/restart" && req.method === "POST") {
    let body: unknown = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {
      /* empty */
    }
    recordPageRestart(body, auditActorOf(req), principalOf(req));
    serverLog("↻ web restart requested from the UI", "lifecycle");
    sendJson(res, { restarting: true, pid: process.pid });
    setImmediate(() => {
      try {
        spawnDetachedWebRestart(PORT);
      } catch (e) {
        serverLog(`  ⚠ web restart failed to spawn: ${(e as Error).message}`);
      }
    });
    return;
  }

  if (pathname === "/api/release/config") {
    if (req.method === "GET") return sendJson(res, releaseService.config());
    if (req.method === "PUT") {
      try {
        const patch = JSON.parse(await readBody(req)) as Partial<ReleaseConfig>;
        if (typeof patch !== "object" || patch === null || Array.isArray(patch))
          return send400(res, "expected a release config object");
        if (patch.repos !== undefined) {
          if (!Array.isArray(patch.repos))
            return send400(res, "repos must be an array");
          for (const r of patch.repos) {
            if (!r || typeof r.name !== "string" || typeof r.wave !== "number")
              return send400(
                res,
                "each repo needs a string name and numeric wave",
              );
          }
        }
        delete (patch as { deploy?: boolean }).deploy;
        writeUserReleaseConfig(patch);
        return sendJson(res, releaseService.config());
      } catch (e) {
        return send400(res, `Invalid request: ${(e as Error).message}`);
      }
    }
    res.writeHead(405);
    res.end("Method not allowed");
    return;
  }

  if (pathname === "/api/release/status" && req.method === "GET") {
    const env = url.searchParams.get("env") ?? "";
    const refresh = url.searchParams.get("refresh") === "1";
    const cfg = releaseService.config();
    if (!cfg.environments.includes(env))
      return send400(res, `Unknown env: ${env}`);
    try {
      const rows = await releaseService.verifyEnv(env, refresh);
      return sendJson(res, { env, rows, fetchedAt: new Date().toISOString() });
    } catch (e) {
      serverLog(`  ⚠ /api/release/status: ${(e as Error).message}`);
      return sendJson(res, { env, rows: [], error: (e as Error).message });
    }
  }

  if (pathname === "/api/release/runs" && req.method === "GET") {
    const refresh = url.searchParams.get("refresh") === "1";
    try {
      return sendJson(res, {
        runs: await releaseService.listRepoRuns(refresh),
      });
    } catch (e) {
      serverLog(`  ⚠ /api/release/runs: ${(e as Error).message}`);
      return sendJson(res, { runs: [], error: (e as Error).message });
    }
  }

  if (pathname === "/api/release/branches" && req.method === "GET") {
    const repo = url.searchParams.get("repo") ?? "";
    const cfg = releaseService.config();
    if (!cfg.repos.some((r) => r.name === repo))
      return send400(res, `Unknown repo: ${repo}`);
    try {
      return sendJson(res, await releaseService.listBranches(repo));
    } catch {
      return sendJson(res, ["main"]);
    }
  }

  if (pathname === "/api/release/deploy/active" && req.method === "GET") {
    return sendJson(res, deploySessions.active());
  }

  if (pathname === "/api/release/deploy") {
    if (req.method === "POST") {
      if (!readReleaseConfig().deploy) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: DEPLOYS_OFF_MESSAGE }));
        return;
      }
      let body: {
        env?: string;
        mode?: string;
        repo?: string;
        ref?: string;
        confirm?: string;
      };
      try {
        body = JSON.parse((await readBody(req)) || "{}");
      } catch {
        return send400(res, "invalid JSON body");
      }
      const env = body.env ?? "";
      const mode = body.mode ?? "all";
      const repoParam = body.repo ?? null;
      const refParam = body.ref || "";
      const confirm = body.confirm ?? "";

      const cfg = releaseService.config();
      if (!cfg.environments.includes(env))
        return send400(res, `Unknown env: ${env}`);
      const isProd = env === "prod";
      if (isProd && confirm !== "prod")
        return send400(res, "Production deploy requires typed confirmation.");

      const notices: ReleaseEvent[] = [];
      let plan: DeployPlanEntry[];
      let label: string;
      if (mode === "single") {
        if (!repoParam)
          return send400(res, "repo required for a single deploy.");
        const r = cfg.repos.find((x) => x.name === repoParam);
        if (!r) return send400(res, `Unknown repo: ${repoParam}`);
        const target = resolveReleaseTarget(r, env, cfg);
        if (target.environments.length > 1)
          return send400(
            res,
            `${r.name} has ${target.environments.length} ${env} environments (${target.environments.join(", ")}); deploy each one from GitHub.`,
          );
        const ref = refParam || target.branch;
        if (ref !== target.branch) {
          const branches = await releaseService.listBranches(repoParam);
          if (!branches.includes(ref))
            return send400(res, `Unknown branch "${ref}" for ${repoParam}.`);
        }
        if (isProd && ref !== target.branch)
          notices.push({
            type: "log",
            level: "warn",
            text: `⚠ HOTFIX: dispatching "${ref}" (not ${target.branch}) to PRODUCTION.`,
          });
        plan = [
          {
            repo: r.name,
            workflow: target.workflows[0],
            ref,
            wave: r.wave,
            inputs: target.inputs,
          },
        ];
        label = `${r.name} @ ${ref} → ${env}`;
      } else {
        const enabled = cfg.repos.filter((r) => r.enabled !== false);
        if (!enabled.length)
          return send400(res, "No repos enabled for deploy.");
        const targets = new Map(
          enabled.map((r) => [r.name, resolveReleaseTarget(r, env, cfg)]),
        );
        const multi = enabled.filter(
          (r) => targets.get(r.name)!.environments.length > 1,
        );
        for (const r of multi)
          notices.push({
            type: "log",
            level: "warn",
            text: `Skipping ${r.name}: ${targets.get(r.name)!.environments.length} ${env} environments; deploy each from GitHub.`,
          });
        plan = enabled
          .filter((r) => !multi.includes(r))
          .map((r) => {
            const t = targets.get(r.name)!;
            return {
              repo: r.name,
              workflow: t.workflows[0],
              ref: t.branch,
              wave: r.wave,
              inputs: t.inputs,
            };
          });
        if (isProd) {
          const nonMain = plan.filter((p) => p.ref !== "main");
          if (nonMain.length)
            return send400(
              res,
              `Deploy-all to prod is main-only. Off-main: ${nonMain
                .map((p) => `${p.repo}@${p.ref}`)
                .join(", ")}. Use a per-repo Hotfix instead.`,
            );
        }
        label = `all → ${env}`;
      }

      notices.unshift({
        type: "log",
        text: `▶ deploy ${mode} → ${env} · ${plan.length} repo(s)`,
      });

      const clashing = deploySessions.conflicts(env, plan);
      if (clashing.length > 0) {
        res.writeHead(409, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: `Already deploying to ${env}: ${clashing.join(", ")}. Wait for it to finish or dismiss its log.`,
            repos: clashing,
          }),
        );
        return;
      }
      const session = deploySessions.start({ env, mode, label, plan, notices });
      serverLog(
        `▶ release deploy ${mode} → ${env} (${plan.length} repos) [${session.id}]`,
        "lifecycle",
      );
      return sendJson(res, session);
    }

    if (req.method === "GET") {
      const id = url.searchParams.get("session") ?? "";
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      const emit = (ev: unknown): void => {
        try {
          res.write(`data: ${JSON.stringify(ev)}\n\n`);
        } catch {
          /* empty */
        }
      };
      const unsub = deploySessions.attach(id, emit);
      if (!unsub) {
        emit({
          type: "log",
          level: "error",
          text: "Deploy session not found (it may have finished long ago or been closed).",
        });
        emit({ type: "done", ok: false, summary: "Session unavailable." });
        res.end();
        return;
      }
      req.on("close", unsub);
      return;
    }

    if (req.method === "DELETE") {
      const id = url.searchParams.get("session") ?? "";
      return sendJson(res, { ok: deploySessions.dismiss(id) });
    }

    res.writeHead(405);
    res.end("Method not allowed");
    return;
  }

  if (
    (pathname.startsWith("/api/workspaces") ||
      pathname.startsWith("/api/workspace/") ||
      pathname.startsWith("/api/service")) &&
    !isLocalEnabled()
  ) {
    res.writeHead(403);
    res.end("Local environment is not enabled for this deployment");
    return;
  }

  if (
    await handleHubProxy(req, res, pathname, {
      upstream: (who) =>
        hubUpstream(
          agentWebDeps({
            hubAgentToken: (h, a) =>
              serverHubAgentTokens(() =>
                syncAgentGrantNote(notificationDeps().store, {
                  connected: true,
                  notCovered: true,
                }),
              ).tokenFor(h, a),
          }),
          who,
        ),
      onMcpInit: (agentId, o) => noteHubMcpInit(getStateDir(), agentId, o),
      onMcpToolsList: (agentId, o) =>
        noteHubMcpTools(getStateDir(), agentId, o),
      onHubAnswer: (agentId, o) => {
        if (o.status === 401) {
          forgetHubToken();
          serverHubAgentTokens().rejected(agentId);
        }
        if (o.sub === "/mcp")
          noteHubMcpCall(getStateDir(), agentId, {
            ok: o.status !== null && o.status >= 200 && o.status < 300,
            ...(o.status === null
              ? { error: o.error ?? "hub didn't answer" }
              : o.status >= 300
                ? {
                    error: `hub (${o.status}): ${http.STATUS_CODES[o.status] ?? "error"}`,
                  }
                : {}),
          });
      },
      whyNotConnected: () => hubTokenProblem(),
    })
  )
    return;
  if (await handleServerAgentRoutes(req, res, pathname)) return;
  if (await handleAgentRoutes(req, res, pathname)) return;
  if (
    await handleSessionList(
      req,
      res,
      pathname,
      guard.ok && (!guard.beyond || !!guard.session || !!guard.principal),
      sessionListDeps(),
    )
  )
    return;

  await handleWorkspaceRoutes(req, res, pathname, url, editors, github);
  if (res.headersSent) return;

  if (pathname === "/api/manifest/validate") {
    if (req.method === "POST") {
      try {
        const body = await readBody(req);
        const { content } = JSON.parse(body) as { content?: string };
        if (typeof content !== "string")
          return send400(res, '"content" string required');
        return sendJson(res, validateManifest(content));
      } catch (e) {
        return send400(res, `Invalid request: ${(e as Error).message}`);
      }
    }
    if (req.method === "GET" || req.method === "HEAD") {
      const filePath = url.searchParams.get("path");
      if (!filePath) return send400(res, '"path" query param required');
      let repoRoots: string[] = [];
      try {
        repoRoots = allWorkspaceCheckouts(agentRowFilter(req) ?? undefined).map(
          (c) => c.repoPath,
        );
      } catch {
        repoRoots = [];
      }
      const r = validateAtPath(filePath, {
        repoRoots,
        heldDir: heldManifestsDir(),
        stateDir: getStateDir(),
      });
      return sendJson(res, r.body, r.status);
    }
  }

  if (
    (COACH_ROUTES as readonly string[]).includes(pathname) &&
    (await handleCoachRoute(req, res, pathname, coachRouteDeps()))
  )
    return;
  if (
    (COACH_APPLY_ROUTES as readonly string[]).includes(pathname) &&
    (await handleCoachApplyRoute(req, res, pathname, coachApplyDeps()))
  )
    return;

  if (pathname === "/api/changelog" && req.method === "GET") {
    const changelogPath = enginePath("CHANGELOG.md");
    try {
      const raw = fs.readFileSync(changelogPath, "utf-8");
      const entries = parseChangelog(raw);
      return sendJson(res, entries);
    } catch {
      return sendJson(res, []);
    }
  }

  if (pathname === "/api/local-dev" && req.method === "POST") {
    if (notAPersonOf(req))
      return sendJson(
        res,
        { ok: false, error: "only a person can change local_dev" },
        403,
      );
    try {
      const body = await readBody(req);
      const { enabled } = JSON.parse(body) as { enabled?: boolean };
      if (typeof enabled !== "boolean")
        return send400(res, '"enabled" boolean required');
      const user = readUserConfig();
      writeUserConfig({ ...user, local_dev: enabled });
      return sendJson(res, { ok: true, local_dev: enabled });
    } catch (e) {
      return send400(res, `Invalid request: ${(e as Error).message}`);
    }
  }

  if (pathname === "/api/sudo-password") {
    if (req.method !== "POST") {
      res.writeHead(405);
      res.end();
      return;
    }
    try {
      const body = await readBody(req);
      const { password, saveToVault } = JSON.parse(body) as {
        password?: string;
        saveToVault?: boolean;
      };
      if (typeof password !== "string" || !password)
        return send400(res, '"password" string required');
      try {
        execFileSync(realSudoPath(), ["-k", "-S", "-v"], {
          input: password + "\n",
          stdio: ["pipe", "pipe", "pipe"],
          timeout: CLI_SPAWN_TIMEOUT_MS,
        });
      } catch {
        return sendJson(res, { ok: false, error: "Incorrect password" }, 401);
      }
      setSudoPassword(password);
      let savedToVault = false;
      let vaultError: string | undefined;
      let refCreated = false;
      if (saveToVault) {
        try {
          refCreated = (await saveSudoToVault(password)).ref === "created";
          savedToVault = true;
          sudoInVault = true;
        } catch (err) {
          vaultError = (err as Error).message;
        }
      }
      return sendJson(res, {
        ok: true,
        savedToVault,
        ...(refCreated ? { refCreated } : {}),
        vaultError,
      });
    } catch (e) {
      return send400(res, `Invalid request: ${(e as Error).message}`);
    }
  }

  if (pathname === "/api/sudo-password/status") {
    const set = hasSudoPassword();
    return sendJson(res, {
      set,
      passwordless: hasPasswordlessSudo(),
      saved: sudoInVault ? "vault" : set ? "session" : null,
      vault: sudoVaultWhere(),
    });
  }

  if (pathname === "/api/sudo-password/forget") {
    if (req.method !== "POST") {
      res.writeHead(405);
      res.end();
      return;
    }
    clearSudoPassword();
    try {
      execFileSync(realSudoPath(), ["-k"], {
        stdio: ["ignore", "ignore", "ignore"],
        timeout: CLI_SPAWN_TIMEOUT_MS,
      });
    } catch {
      /* empty */
    }
    let vaultCleared = false;
    let vaultError: string | undefined;
    if (sudoInVault) {
      try {
        await saveSudoToVault("");
        vaultCleared = true;
        sudoInVault = false;
      } catch (err) {
        vaultError = (err as Error).message;
      }
    }
    return sendJson(res, {
      ok: true,
      vaultCleared,
      ...(vaultError ? { vaultError } : {}),
    });
  }

  if (pathname === "/api/sudo-password/vault-status") {
    return sendJson(res, await sudoVaultStatus());
  }

  if (pathname === "/api/sudo-password/load-from-vault") {
    if (req.method !== "POST") {
      res.writeHead(405);
      res.end();
      return;
    }
    if (!sudoRef()) {
      return sendJson(res, {
        ok: false,
        reason: "not-configured",
        message: notConfiguredMessage(SUDO_REF_NAME),
      });
    }
    const password = await readSudoFromVault();
    if (!password) {
      return sendJson(res, { ok: false, reason: "not-found" });
    }
    try {
      execFileSync(realSudoPath(), ["-k", "-S", "-v"], {
        input: password + "\n",
        stdio: ["pipe", "pipe", "pipe"],
        timeout: CLI_SPAWN_TIMEOUT_MS,
      });
    } catch {
      return sendJson(res, { ok: false, reason: "stale" });
    }
    setSudoPassword(password);
    sudoInVault = true;
    return sendJson(res, { ok: true });
  }

  if (pathname === "/api/scope") {
    if (req.method === "GET") return sendJson(res, scopePayload(scopeView()));
    if (req.method === "POST") {
      let body: { scope?: unknown };
      try {
        body = JSON.parse(await readBody(req)) as { scope?: unknown };
      } catch {
        return send400(res, "invalid JSON");
      }
      const parsed = parseScope(body.scope, getActiveWorkspaces());
      if (!parsed.ok) return send400(res, parsed.error);
      const user = readUserConfig();
      const view = storedView(parsed.value);
      if (view) user.view = view;
      else delete user.view;
      writeUserConfig(user);
      return sendJson(res, scopePayload(scopeView(parsed.value)));
    }
  }

  if (pathname === "/api/settings/undo" && req.method === "POST") {
    const opUndo = operatorActOf(req) === "setting-undo";
    if (!opUndo && (notAPersonOf(req) || fixturePersonOf(req)))
      return sendJson(
        res,
        {
          ok: false,
          error: "only a person can undo a change made without asking",
        },
        403,
      );
    let id = "";
    try {
      const raw = await readBodyCapped(req, GRANT_BODY_MAX);
      const b = JSON.parse(raw ?? "null") as { approval?: unknown } | null;
      id = typeof b?.approval === "string" ? b.approval.trim() : "";
    } catch {
      id = "";
    }
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id))
      return send400(res, "approval: the held write's id");
    const a = approvalDeps().queue.get(id);
    if (opUndo && !(a && testBedAsker(getStateDir(), a.actor)))
      return sendJson(
        res,
        {
          ok: false,
          error:
            "the test operator may undo only what a test bed's own agent changed",
        },
        403,
      );
    if (!a) return sendJson(res, { ok: false, error: "no such change" }, 404);
    if (a.action.startsWith("project_event_feed_")) {
      const u = undoEventFeed(agentWebDeps(), a);
      if (!u.ok) return sendJson(res, { ok: false, error: u.error }, 409);
      auditConfig({ verb: "config-write", detail: `undo: ${u.note}` });
      try {
        notificationDeps().store.dropUndo(id);
      } catch {
        /* empty */
      }
      return sendJson(res, { ok: true, note: u.note });
    }
    const r = undoSettingChange(
      settingChangeDeps({
        userFile: userConfigPath(),
        stateDir: getStateDir(),
        audit: (detail, reason) =>
          auditConfig({
            verb: "config-write",
            detail: `undo: ${detail}`,
            ...(reason ? { reason } : {}),
          }),
      }),
      a,
    );
    if (!r.ok) return sendJson(res, { ok: false, error: r.error }, 409);
    try {
      notificationDeps().store.dropUndo(id);
    } catch {
      /* empty */
    }
    return sendJson(res, { ok: true, key: r.key, note: r.note });
  }

  if (pathname === "/api/settings") {
    if (req.method === "GET") {
      const user = readUserConfig();
      prunedFixturePins(
        getStateDir(),
        shellPrefs(user.shell, pinProjects()).pins,
      );
      const editorList = editors.listEditors();
      const terminalList = editors.listTerminals();
      return sendJson(res, {
        editor: user.editor ?? null,
        editors: editorList,
        terminal: user.terminal ?? null,
        terminals: terminalList,
        editor_overrides: user.editor_overrides ?? {},
        languages: SUPPORTED_LANGUAGES,
        ...cliRowSettings(user),
        graph: graphPrefs(user.graph),
        appearance: appearancePrefs(user.appearance),
        shell: shellPrefs(user.shell, pinProjects()),
        agents_layout: agentsLayout(user),
        coach_counts: coachCounts(user),
        agents_helpers_shown: helpersShown(user),
        bell_kinds: bellKinds(user),
        bell_fold_days: bellFoldDays(user),
        alerts: alertSettings(user),
        editor_open: editorOpen(user),
        distribution: distributionSettings(getDistRoot()),
        user_web_port: userWebPort(user as Record<string, unknown>),
        language: uiLanguage(user.language),
        ui_languages: UI_LANGUAGES,
        time_zone: timeZonePref(user.time_zone),
        agents_default_mode: user.agents?.default_mode ?? null,
        health_poll: healthPollSeconds(() => user),
        git_reads: { at_once: gitReadsAtOnce(() => user) },
        hub_groups: (() => {
          const h = (user as Record<string, unknown>).hub as
            | { groups?: unknown; groups_cache_seconds?: unknown }
            | undefined;
          const c = h?.groups_cache_seconds;
          return {
            mode: hubGroupsMode(h?.groups) ?? "auto",
            cache_seconds: typeof c === "number" ? c : 30,
          };
        })(),
        hub_delivery_loop:
          (
            (user as Record<string, unknown>).hub as
              | { delivery_loop?: unknown }
              | undefined
          )?.delivery_loop !== false,
        agents_mode_overrides: workspacesOverridingAgentMode(),
        server_agent_self_update: selfUpdateAuto() ? "auto" : "ask",
        ...approvalsSettings(user.approvals, installModeOf(user)),
        install_mode: installModeOf(user),
        install_mode_from: resolveInstallMode(user, denModeConfig()).from,
        ...updateCheckSettings(),
        feedback_enabled: (() => {
          try {
            return readFeedbackSettings(
              getEngineRoot(),
              path.join(getDistRoot(), product().configFile),
              user.feedback,
            ).enabled;
          } catch {
            return true;
          }
        })(),
        gate_slots: gates().settings(),
        service_mode: installedServiceMode(),
        ...(() => {
          let keep: boolean | undefined;
          try {
            keep = agentsKeepRunningAfterLogout(() => user);
          } catch {
            keep = false;
          }
          const mode = installedServiceMode();
          return {
            keep_running_after_logout:
              keep ?? (mode === null || mode === "always"),
            keep_running_unset: keep === undefined && mode === "login",
          };
        })(),
        agent_signin: await agentSigninView(),
        agent_accounts: agentAccountsView(),
        embed: embedSettings(user),
        machine_name: machineNameSetting(user),
        machine_name_default: machineLabel(null, os.hostname()),
        agents_git_name: agentGitText(user, "name"),
        agents_git_email: agentGitText(user, "email"),
        op_token_source: opTokenSourceSetting(),
      });
    }
    if (req.method === "POST") {
      try {
        const body = JSON.parse(await readBody(req)) as {
          editor?: string | null;
          terminal?: string | null;
          editor_overrides?: Record<string, string> | null;
          graph?: unknown;
          appearance?: unknown;
          shell?: unknown;
          language?: unknown;
          time_zone?: unknown;
          machine_name?: unknown;
          agents_git_name?: unknown;
          agents_git_email?: unknown;
          agents_layout?: unknown;
          coach_counts?: unknown;
          agents_helpers_shown?: unknown;
          bell_kinds?: unknown;
          bell_fold_days?: unknown;
          alerts?: unknown;
          editor_open?: unknown;
          hub_allow_tools?: unknown;
          hub_delivery_loop?: unknown;
          hub_groups?: unknown;
          hub_url?: unknown;
          agents_default_mode?: unknown;
          server_agent_self_update?: unknown;
          local_dev?: unknown;
          cli_tabs?: unknown;
          log_window_lines?: unknown;
          panes_reconnect?: unknown;
          crash_loop?: unknown;
          web_bridge?: unknown;
          web_github?: unknown;
          web_ready?: unknown;
          web_pairing?: unknown;
          web_agent_view?: unknown;
          web_sessions?: unknown;
          gate_slots?: unknown;
          agents_list?: unknown;
          agents_shell?: unknown;
          agents_draft?: unknown;
          agents_resume?: unknown;
          restore_services_on_boot?: unknown;
          agent_issue_writes?: unknown;
          coach?: unknown;
          agent_context?: unknown;
          reports?: unknown;
          server_log?: unknown;
          feedback?: unknown;
          address_check?: unknown;
          process_lookup?: unknown;
          agent_hooks?: unknown;
          sessions?: unknown;
          agents_limits?: unknown;
          skill_packs?: unknown;
          held_writes?: unknown;
          health_poll?: unknown;
          menu_load?: unknown;
          git_reads?: unknown;
          github?: unknown;
          embed?: unknown;
          approvals_policy?: unknown;
          approvals_watch?: unknown;
          approvals_critical?: unknown;
          approvals_settings?: unknown;
          install_mode?: unknown;
        };
        if (
          Object.prototype.hasOwnProperty.call(body, "test_install") ||
          Object.prototype.hasOwnProperty.call(body, "web_test_install")
        )
          return sendJson(
            res,
            {
              ok: false,
              code: "test_install_by_hand",
              error: testInstallByHandRefusal(product().configFile),
            },
            403,
          );
        const user = readUserConfig();
        const fixture = fixturePersonOf(req);
        const personOnly = personOnlyFields(body, fixture);
        if (personOnly.length && notAPersonOf(req))
          return sendJson(
            res,
            {
              ok: false,
              error: `only a person can change ${personOnly.join(", ")}`,
            },
            403,
          );
        {
          const c = patchCliRows(user as Record<string, unknown>, {
            local_dev: body.local_dev,
            cli_tabs: body.cli_tabs,
            log_window_lines: body.log_window_lines,
            panes_reconnect: body.panes_reconnect,
            crash_loop: body.crash_loop,
            web_bridge: body.web_bridge,
            web_github: body.web_github,
            web_ready: body.web_ready,
            web_pairing: body.web_pairing,
            web_agent_view: body.web_agent_view,
            web_sessions: body.web_sessions,
            agents_list: body.agents_list,
            agents_shell: body.agents_shell,
            agents_draft: body.agents_draft,
            agents_resume: body.agents_resume,
            restore_services_on_boot: body.restore_services_on_boot,
            agent_issue_writes: body.agent_issue_writes,
            agent_context: body.agent_context,
            reports: body.reports,
            server_log: body.server_log,
            feedback: body.feedback,
            address_check: body.address_check,
            process_lookup: body.process_lookup,
            agent_hooks: body.agent_hooks,
            sessions: body.sessions,
            agents_limits: body.agents_limits,
            held_writes: body.held_writes,
            health_poll: body.health_poll,
            menu_load: body.menu_load,
            git_reads: body.git_reads,
            github: body.github,
          });
          if (!c.ok) return send400(res, c.error);
        }
        if (body.skill_packs !== undefined) {
          const sp = patchSkillPacksBody(
            user as Record<string, unknown>,
            body.skill_packs,
            denForCaps(),
          );
          if (!sp.ok) return send400(res, sp.error);
        }
        let gatePatch: GateSettingsPatch | undefined;
        if (body.gate_slots !== undefined) {
          const g = checkGatePatch(body.gate_slots);
          if (!g.ok) return send400(res, g.error);
          gatePatch = g.patch;
        }
        let modesChanged = false;
        if (body.agents_default_mode !== undefined) {
          const v = body.agents_default_mode;
          const agents = { ...(user.agents ?? {}) };
          if (v === null || v === "") delete agents.default_mode;
          else
            try {
              agents.default_mode = checkIntent(v, "agents_default_mode");
            } catch (e) {
              return send400(res, (e as Error).message);
            }
          if (Object.keys(agents).length) user.agents = agents;
          else delete user.agents;
          modesChanged = true;
        }
        if (body.server_agent_self_update !== undefined) {
          const v = body.server_agent_self_update ?? "ask";
          if (v !== "ask" && v !== "auto")
            return send400(
              res,
              "server_agent_self_update is ask, auto or null",
            );
          const sa = { ...(user.server_agent ?? {}) };
          delete sa.self_update_from;
          sa.self_update = v;
          user.server_agent = sa;
        }
        if (
          body.approvals_policy !== undefined ||
          body.approvals_watch !== undefined ||
          body.approvals_critical !== undefined ||
          body.approvals_settings !== undefined
        ) {
          const a = patchApprovals(user.approvals, {
            policy: body.approvals_policy,
            watch: body.approvals_watch,
            critical: body.approvals_critical,
            settings: body.approvals_settings,
          });
          if (!a.ok) return send400(res, a.error);
          if (a.value) user.approvals = a.value;
          else delete user.approvals;
        }
        if (body.install_mode !== undefined) {
          const v = body.install_mode;
          if (v !== null && v !== "" && v !== "personal" && v !== "strict")
            return send400(res, "install_mode is personal, strict or null");
          if (
            v !== "strict" &&
            readInstallMode({}, denModeConfig()) === "strict"
          )
            return sendJson(
              res,
              {
                ok: false,
                error:
                  "The distribution's den.yml sets install_mode: strict, and a person can't loosen it.",
              },
              409,
            );
          if (v === null || v === "") delete user.install_mode;
          else user.install_mode = v;
        }
        if (body.hub_allow_tools !== undefined) {
          const h = patchHubAllowTools(
            user as Record<string, unknown>,
            body.hub_allow_tools,
          );
          if (!h.ok) return send400(res, h.error);
        }
        if (body.hub_groups !== undefined) {
          const h = patchHubGroups(
            user as Record<string, unknown>,
            body.hub_groups,
          );
          if (!h.ok) return send400(res, h.error);
        }
        if (body.hub_delivery_loop !== undefined) {
          const h = patchHubDeliveryLoop(
            user as Record<string, unknown>,
            body.hub_delivery_loop,
          );
          if (!h.ok) return send400(res, h.error);
        }
        let hubSaved: { before: HubConfig | null; url: string | null } | null =
          null;
        if (body.hub_url !== undefined) {
          let before: HubConfig | null = null;
          try {
            before = readHubConfig();
          } catch {
            before = null;
          }
          const h = patchHubUrl(user as Record<string, unknown>, body.hub_url);
          if (!h.ok) return send400(res, h.error);
          hubSaved = { before, url: h.url };
        }
        if (body.agents_layout !== undefined) {
          const l = patchAgentsLayout(user, body.agents_layout);
          if (!l.ok) return send400(res, l.error);
        }
        const co = patchCoachPrefs(user, body.coach_counts, body.coach);
        if (!co.ok) return send400(res, co.error);
        if (body.agents_helpers_shown !== undefined) {
          const h = patchHelpersShown(user, body.agents_helpers_shown);
          if (!h.ok) return send400(res, h.error);
        }
        if (body.bell_kinds !== undefined) {
          const k = patchBellKinds(user, body.bell_kinds);
          if (!k.ok) return send400(res, k.error);
        }
        if (body.bell_fold_days !== undefined) {
          const f = patchBellFoldDays(user, body.bell_fold_days);
          if (!f.ok) return send400(res, f.error);
        }
        if (body.alerts !== undefined) {
          const a = patchAlerts(user, body.alerts);
          if (!a.ok) return send400(res, a.error);
        }
        if (body.editor_open !== undefined) {
          const e = patchEditorOpen(user, body.editor_open);
          if (!e.ok) return send400(res, e.error);
        }
        if (body.embed !== undefined) {
          const e = patchEmbed(user, body.embed);
          if (!e.ok) return send400(res, e.error);
        }
        if (body.machine_name !== undefined) {
          let name: string | null;
          try {
            name = parseMachineName(body.machine_name);
          } catch (e) {
            return send400(res, (e as Error).message);
          }
          const web = { ...(user.web ?? {}) };
          if (name) web.machine_name = name;
          else delete web.machine_name;
          if (Object.keys(web).length) user.web = web;
          else delete user.web;
        }
        for (const [k, v] of [
          ["name", body.agents_git_name],
          ["email", body.agents_git_email],
        ] as const) {
          if (v === undefined) continue;
          let val: string | undefined;
          try {
            val = agentGitIdentityValue(k, v);
          } catch (e) {
            return send400(res, (e as Error).message);
          }
          const agents = { ...(user.agents ?? {}) } as Record<string, unknown>;
          const git = { ...((agents.git as Record<string, unknown>) ?? {}) };
          if (val) git[k] = val;
          else delete git[k];
          if (Object.keys(git).length) agents.git = git;
          else delete agents.git;
          if (Object.keys(agents).length) user.agents = agents as never;
          else delete user.agents;
        }
        const shellBody =
          body.shell === null && fixture ? { pins: [] } : body.shell;
        if (shellBody === null) {
          delete user.shell;
          writeFixturePins(getStateDir(), [], []);
        } else if (shellBody !== undefined) {
          const projectsOf = pinProjects();
          const before = shellPrefs(user.shell, projectsOf);
          const sh = mergeShellPrefs(before, shellBody, projectsOf);
          if (!sh.ok) return send400(res, sh.error);
          const added = prunedFixturePins(getStateDir(), before.pins);
          if (fixture) {
            const f = fixtureSave(before.pins, sh.value.pins, added);
            sh.value.pins = f.pins;
            writeFixturePins(getStateDir(), f.added, f.pins);
          } else writeFixturePins(getStateDir(), added, sh.value.pins);
          const stored = storedShell(sh.value);
          if (stored) user.shell = stored as UserConfig["shell"];
          else delete user.shell;
        }
        if (body.graph === null) delete user.graph;
        else if (body.graph !== undefined) {
          const g = patchStoredGraph(user.graph, body.graph);
          if (!g.ok) return send400(res, g.error);
          if (g.value) user.graph = g.value as UserConfig["graph"];
          else delete user.graph;
        }
        if (body.appearance === null) delete user.appearance;
        else if (body.appearance !== undefined) {
          const a = mergeAppearancePrefs(
            appearancePrefs(user.appearance),
            body.appearance,
            (id) => !!findTheme(themeDeps.roots(), id)?.ok,
          );
          if (!a.ok) return send400(res, a.error);
          const stored = storedAppearance(a.value);
          if (stored) user.appearance = stored;
          else delete user.appearance;
        }
        if (body.language !== undefined) {
          const clear =
            body.language === null ||
            body.language === "" ||
            body.language === "en";
          if (!clear && !isUiLanguage(body.language))
            return send400(
              res,
              `language must be one of ${UI_LANGUAGES.map((l) => `"${l}"`).join(", ")}`,
            );
          if (clear) delete user.language;
          else user.language = body.language as string;
        }
        if (body.time_zone !== undefined) {
          const clear = body.time_zone === null || body.time_zone === "";
          if (!clear && !isTimeZone(body.time_zone))
            return send400(res, "time_zone must be an IANA time zone");
          if (clear) delete user.time_zone;
          else user.time_zone = body.time_zone as string;
        }
        if (body.editor === null || body.editor === "") {
          delete user.editor;
        } else if (body.editor !== undefined) {
          if (!editors.isKnownEditor(body.editor))
            return send400(res, `Unknown editor "${body.editor}"`);
          user.editor = body.editor;
        }
        if (body.terminal === null || body.terminal === "") {
          delete user.terminal;
        } else if (body.terminal !== undefined) {
          if (!editors.isKnownTerminal(body.terminal))
            return send400(res, `Unknown terminal "${body.terminal}"`);
          user.terminal = body.terminal;
        }
        if (body.editor_overrides === null) {
          delete user.editor_overrides;
        } else if (body.editor_overrides !== undefined) {
          const langKeys = new Set<string>(
            SUPPORTED_LANGUAGES.map((l) => l.key),
          );
          const cleaned: Record<string, string> = {};
          for (const [lang, editorKey] of Object.entries(
            body.editor_overrides,
          )) {
            if (!langKeys.has(lang))
              return send400(res, `Unknown language "${lang}"`);
            if (!editorKey) continue;
            if (!editors.isKnownEditor(editorKey))
              return send400(res, `Unknown editor "${editorKey}"`);
            cleaned[lang] = editorKey;
          }
          if (Object.keys(cleaned).length > 0) {
            user.editor_overrides = cleaned;
          } else {
            delete user.editor_overrides;
          }
        }
        if (gatePatch) {
          const a = auditActorOf(req);
          const patch = gatePatch;
          try {
            await gateLocked(() =>
              gates().writeSettings(
                patch,
                a
                  ? actorLabel(a)
                  : `${product().title} · Settings page · a person`,
              ),
            );
          } catch (e) {
            if (!(e instanceof GateLockBusy)) throw e;
            return sendJson(
              res,
              {
                ok: false,
                error:
                  "the gate's lock stayed busy (a slot decision was being made), so nothing was saved: save again",
              },
              503,
            );
          }
        }
        personSetCaps(readUserConfig(), user, denForCaps());
        writeUserConfig(user);
        if (hubSaved) {
          const saved = hubSaved;
          const m = await import("../../hub-link/hub-change.js");
          await m
            .hubUrlSaved(
              await m.defaultHubChangeDeps(),
              saved.before,
              saved.url,
            )
            .catch((e: unknown) =>
              serverLog(
                `  ⚠ Hub change: ${String((e as Error)?.message ?? e).slice(0, 200)}`,
                "warn",
              ),
            );
        }
        if (modesChanged || body.skill_packs !== undefined)
          void import("../../agents/agent-routes.js").then((m) => m.applyModesNow());
        return sendJson(res, {
          ok: true,
          ...cliRowSettings(user),
          skill_packs: (() => {
            try {
              return skillPacksData(user, denForCaps());
            } catch {
              return null;
            }
          })(),
          gate_slots: gates().settings(),
          agents_default_mode: user.agents?.default_mode ?? null,
          hub_delivery_loop:
            (
              (user as Record<string, unknown>).hub as
                | { delivery_loop?: unknown }
                | undefined
            )?.delivery_loop !== false,
          server_agent_self_update: selfUpdateAuto() ? "auto" : "ask",
          ...approvalsSettings(user.approvals, installModeOf(user)),
          install_mode: installModeOf(user),
          install_mode_from: resolveInstallMode(user, denModeConfig()).from,
          editor: user.editor ?? null,
          terminal: user.terminal ?? null,
          editor_overrides: user.editor_overrides ?? {},
          graph: graphPrefs(user.graph),
          appearance: appearancePrefs(user.appearance),
          shell: shellPrefs(user.shell, pinProjects()),
          language: uiLanguage(user.language),
          time_zone: timeZonePref(user.time_zone),
          machine_name: machineNameSetting(user),
          agents_git_name: agentGitText(user, "name"),
          agents_git_email: agentGitText(user, "email"),
          agents_layout: agentsLayout(user),
          coach_counts: coachCounts(user),
          agents_helpers_shown: helpersShown(user),
          bell_kinds: bellKinds(user),
          bell_fold_days: bellFoldDays(user),
          alerts: alertSettings(user),
          editor_open: editorOpen(user),
          embed: embedSettings(user),
        });
      } catch (e) {
        return send400(res, `Invalid request: ${(e as Error).message}`);
      }
    }
  }

  if (pathname === "/api/editor/open" && req.method === "POST") {
    try {
      const body = JSON.parse(await readBody(req)) as { path?: string };
      if (!body.path) return send400(res, '"path" is required');

      let openPath = body.path;
      while (openPath && !fs.existsSync(openPath)) {
        const parent = path.dirname(openPath);
        if (parent === openPath) break;
        openPath = parent;
      }

      const user = readUserConfig();
      const ws = getActiveWorkspace();
      const effectiveEditor = editors.resolveEditorForRepo(
        openPath,
        user.editor,
        user.editor_overrides,
        ws?.config.editor,
      );
      if (!effectiveEditor)
        return sendJson(
          res,
          { ok: false, error: "No editor configured. Set one in Settings." },
          400,
        );
      const cmd = editors.resolveEditorCmd(effectiveEditor);
      if (!cmd)
        return sendJson(
          res,
          {
            ok: false,
            error: `Editor "${effectiveEditor}" not found on this machine.`,
          },
          400,
        );
      const safePath = openPath.replace(/'/g, "'\\''");
      if (editors.isTerminalEditor(effectiveEditor)) {
        const tmp = path.join(
          os.tmpdir(),
          `${product().cli}-open-${Date.now()}.command`,
        );
        fs.writeFileSync(tmp, `#!/bin/bash\ncd '${safePath}' && '${cmd}' .\n`, {
          mode: 0o755,
        });
        const result = spawnSync("open", [tmp], {
          timeout: CLI_SPAWN_TIMEOUT_MS,
        });
        setTimeout(() => {
          try {
            fs.unlinkSync(tmp);
          } catch {
            /* empty */
          }
        }, 3_000);
        if (result.status !== 0) {
          const stderr = result.stderr?.toString().trim() ?? "";
          return sendJson(
            res,
            {
              ok: false,
              error: stderr || "Failed to open Terminal.app.",
              runCmd: `${cmd} ${openPath}`,
            },
            500,
          );
        }
      } else {
        spawn(cmd, [openPath], { detached: true, stdio: "ignore" }).unref();
      }
      return sendJson(res, { ok: true });
    } catch (e) {
      return send400(res, `Invalid request: ${(e as Error).message}`);
    }
  }

  if (pathname === "/api/terminal/open" && req.method === "POST") {
    try {
      const body = JSON.parse(await readBody(req)) as { path?: string };
      if (!body.path) return send400(res, '"path" is required');

      let openPath = body.path;
      while (openPath && !fs.existsSync(openPath)) {
        const parent = path.dirname(openPath);
        if (parent === openPath) break;
        openPath = parent;
      }

      const user = readUserConfig();
      if (!user.terminal)
        return sendJson(
          res,
          {
            ok: false,
            error: "No terminal app configured. Set one in Settings.",
          },
          400,
        );

      const appName = editors.resolveTerminalApp(user.terminal);
      if (!appName)
        return sendJson(
          res,
          {
            ok: false,
            error: `Terminal "${user.terminal}" not found on this machine.`,
          },
          400,
        );

      const safePath = openPath.replace(/'/g, "'\\''");
      const tmp = path.join(
        os.tmpdir(),
        `${product().cli}-term-${Date.now()}.command`,
      );
      fs.writeFileSync(tmp, `#!/bin/bash\ncd '${safePath}' && exec $SHELL\n`, {
        mode: 0o755,
      });
      const result = spawnSync("open", ["-a", appName, tmp], {
        timeout: 5_000,
      });
      setTimeout(() => {
        try {
          fs.unlinkSync(tmp);
        } catch {
          /* empty */
        }
      }, 3_000);

      if (result.status !== 0) {
        const stderr = result.stderr?.toString().trim() ?? "";
        return sendJson(
          res,
          {
            ok: false,
            error: stderr || `Failed to open ${appName}.`,
            runCmd: `cd '${safePath}'`,
          },
          500,
        );
      }
      return sendJson(res, { ok: true });
    } catch (e) {
      return send400(res, `Invalid request: ${(e as Error).message}`);
    }
  }

  if (
    process.env.DEN_DEBUG_ROUTES === "1" &&
    (pathname === "/api/_den/slow" || pathname === "/api/_den/block")
  ) {
    const ms = Math.min(Number(url.searchParams.get("ms")) || 0, 10_000);
    if (pathname === "/api/_den/block") {
      const end = Date.now() + ms;
      while (Date.now() < end);
    } else await new Promise((r) => setTimeout(r, ms));
    return sendJson(res, { ok: true });
  }

  if (
    process.env.DEN_DEBUG_ROUTES === "1" &&
    (pathname === "/_den/throw" || pathname === "/api/_den/throw")
  ) {
    throw new Error("a debug route threw (DEN_DEBUG_ROUTES)");
  }

  sendNotFound(req, res, pathname, requestId);
}

function sendNotFound(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  requestId: string,
): void {
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    const engine = engineCheck();
    if (engine.stale)
      return sendJson(
        res,
        {
          ok: false,
          error: engineStaleMessage(engine, product().cli),
          code: "engine_stale",
          loaded: engine.loaded.version,
          onDisk: engine.onDisk.version,
        },
        404,
      );
    return sendJson(
      res,
      {
        ok: false,
        error: `No such API route: ${req.method ?? "GET"} ${pathname}`,
        code: "not_found",
      },
      404,
    );
  }
  if (wantsHtmlPage(req, pathname))
    return sendErrorPage(req, res, {
      status: 404,
      path: pathname,
      requestId,
      plugin: pluginForPath(pathname, ROOT),
    });
  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not found");
}

const REQUEST_IDS = new WeakMap<http.IncomingMessage, string>();
function requestIdOf(req: http.IncomingMessage): string {
  let id = REQUEST_IDS.get(req);
  if (!id) {
    id =
      clientRequestId(req) ??
      traceRequestId(req.headers.traceparent) ??
      newRequestId();
    REQUEST_IDS.set(req, id);
  }
  return id;
}

const server = http.createServer((req, res) => {
  EDGE_PROVED(req);
  const wait = agentPeerWaitMs(req);
  const handle = () =>
    inRequestLockScope(() =>
      wait === null
        ? handleRequest(req, res)
        : peerSettled(req, wait).then(() => handleRequest(req, res)),
    );
  (req.headers[TEST_PERSON_HEADER] !== undefined
    ? inTestPersonScope(handle)
    : handle()
  ).catch((err: unknown) => {
    const requestId = requestIdOf(req);
    const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
    const route = routeTemplate(pathname);
    const method = req.method ?? "GET";
    if (err instanceof SessionStoreUnreadable) {
      serverLog(
        `  ⚠ ${method} ${route} (req ${requestId}): ${err.message}`,
        "warn",
      );
      try {
        if (res.headersSent) {
          res.end();
          return;
        }
        res.setHeader("Retry-After", "2");
        if (pathname === "/api" || pathname.startsWith("/api/")) {
          sendJson(
            res,
            { ok: false, error: err.message, code: "sessions_unreadable" },
            503,
          );
          return;
        }
        res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(`${err.message} (request id ${requestId})`);
      } catch {
        /* empty */
      }
      return;
    }
    if (isConfigError(err)) {
      serverLog(
        `  ⚠ ${method} ${route} (req ${requestId}): ${err.message}`,
        "error",
      );
      try {
        if (res.headersSent) {
          res.end();
          return;
        }
        if (pathname === "/api" || pathname.startsWith("/api/")) {
          sendJson(res, configErrorBody(err), CONFIG_ERROR_STATUS);
          return;
        }
        if (wantsHtmlPage(req, pathname)) {
          sendErrorPage(req, res, {
            status: CONFIG_ERROR_STATUS,
            path: pathname,
            message: err.message,
            issues: configErrorBody(err).issues,
            cli: product().cli,
            requestId,
          });
          return;
        }
        res.writeHead(CONFIG_ERROR_STATUS, { "Content-Type": "text/plain" });
        res.end(`${err.message} (request id ${requestId})`);
      } catch {
        /* empty */
      }
      return;
    }
    const stack =
      err instanceof Error ? (err.stack ?? err.message) : String(err);
    serverLog(
      `  ✗ ${method} ${route} failed (req ${requestId}): ${stack}`,
      "error",
    );
    if (SILENT)
      console.error(
        `[server] ${method} ${route} failed (req ${requestId}):`,
        err,
      );
    try {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (pathname === "/api" || pathname.startsWith("/api/")) {
        sendJson(
          res,
          {
            ok: false,
            error: `${method} ${route} failed on the server`,
            code: "internal",
          },
          500,
        );
        return;
      }
      if (wantsHtmlPage(req, pathname)) {
        sendErrorPage(req, res, { status: 500, method, route, requestId });
        return;
      }
      res.writeHead(500, { "Content-Type": "text/plain" });
      res.end(`Den hit an error (request id ${requestId})`);
    } catch {
      /* empty */
    }
  });
});

try {
  applyKeepAlive(server, readWebKeepAliveSeconds());
} catch (e) {
  applyKeepAlive(server, WEB_KEEP_ALIVE_SECONDS_DEFAULT);
  serverLog(
    `  ⚠ ${(e as Error).message}; using ${WEB_KEEP_ALIVE_SECONDS_DEFAULT} s`,
    "warn",
  );
}

server.on("connection", (sock: net.Socket) => watchPeer(sock));

server.on(
  "upgrade",
  (req: http.IncomingMessage, socket: net.Socket, head: Buffer) => {
    socket.on("error", () => undefined);
    const wait = agentPeerWaitMs(req);
    if (wait === null) return handleUpgrade(req, socket, head);
    void peerSettled(req, wait)
      .catch(() => undefined)
      .then(() => handleUpgrade(req, socket, head));
  },
);

function traceUpgradeSignin(
  pathname: string,
  g: Extract<GuardResult, { ok: false }>,
): void {
  const route = isSessionIoPath(pathname)
    ? "/api/sessions/:id/io"
    : routeTemplate(pathname);
  try {
    recordAction(null, {
      verb: "request",
      detail: `WS ${route} ${g.status}`,
      outcome: "refused",
      reason: g.code,
    });
  } catch {
    /* empty */
  }
  const line = `  ⚠ WS ${route} → ${g.status} ${g.code}`;
  if (!SILENT) return;
  if (!outputLost()) process.stderr.write(line + "\n");
}

function handleUpgrade(
  req: http.IncomingMessage,
  socket: net.Socket,
  head: Buffer,
): void {
  EDGE_PROVED(req);
  const requestId = requestIdOf(req);
  const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
  const guard = checkRequest(req, GUARD, product().cli, product().title);
  const refuse = (status: number, error: string, code: string) =>
    refuseUpgrade(
      socket,
      status,
      { ok: false, error, code, requestId },
      http.STATUS_CODES[status] ?? "",
    );
  if (!guard.ok) {
    serverLog(
      `  ${logTimestamp()}  ${bold("WS  ")}  ${pathname}  →  ${logStatus(guard.status)}` +
        dim(`  req ${requestId}`),
      "request",
    );
    auditGuardRefusal(req, pathname, guard);
    if (guard.code === "signin_required") traceUpgradeSignin(pathname, guard);
    if (guard.code === "edge_starting")
      return refuseUpgrade(
        socket,
        503,
        { ok: false, error: guard.error, code: guard.code, requestId },
        http.STATUS_CODES[503] ?? "",
        { "Retry-After": "1" },
      );
    return refuse(guard.status, guard.error, guard.code);
  }
  setPrincipal(req, guard.principal);
  if (guard.principal?.kind === "person-browser" && guard.principal.view) {
    const v = guard.principal.view;
    auditAgentView(
      v.agent,
      v.workspace,
      `WS ${routeTemplate(pathname)}`,
      "agent_view",
    );
    return refuse(403, agentViewRefusedText(v.agent), "agent_view");
  }
  if (
    guard.principal?.kind === "person-browser" &&
    guard.principal.fixture &&
    !operatorRefusal({
      operatorInstall: operatorInstallNow(),
      via: guard.via,
      beyond: guard.beyond,
      method: "GET",
      pathname,
      forwarded: hasForwardingHeaders(req.headers),
      edgeLocal: guard.edgeLocal,
    })
  ) {
    markOperatorAct(req, "terminal-attach");
    recordAction(
      auditActorOf(req),
      {
        verb: "test-operator",
        detail: `terminal-attach ${pathname.slice(0, 200)}`,
      },
      OPERATOR_PRINCIPAL,
    );
  } else if (
    guard.principal?.kind === "person-browser" &&
    guard.principal.fixture
  ) {
    recordAction(
      null,
      {
        verb: "fixture-scope",
        detail: `WS ${routeTemplate(pathname)}`,
        outcome: "refused",
        reason: "fixture_scope",
      },
      FIXTURE_PRINCIPAL,
    );
    return refuse(
      403,
      "The fixture person can't open a terminal.",
      "fixture_scope",
    );
  }
  if (!isSessionIoPath(pathname))
    return refuse(404, "No WebSocket route here", "not_found");
  if (guard.session) trackSessionSocket(guard.session.key, socket);
  handleSessionUpgrade(req, socket, head, pathname, requestId).catch(
    (err: unknown) => {
      serverLog(
        `  ✗ WS ${routeTemplate(pathname)} failed (req ${requestId}): ${
          err instanceof Error ? err.message : String(err)
        }`,
        "error",
      );
      socket.destroy();
    },
  );
}

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(
      `\n  ✗ Port ${PORT} is already in use.\n` +
        `\n  Another ${product().cli} server may be running, or its service holds the port.` +
        `\n  ${product().cli} service status   # is the service running it?` +
        `\n  ${product().cli} web restart      # restarts the service, or the plain server\n`,
    );
    process.exit(1);
  }
  throw err;
});

loadDaemonsFromFile();
const daemonsAtStart = listDaemons();
const prunedAtStart = new Map<string, "unresolved" | "stale" | "dead">();
startupPrune = pruneDeadDaemonsAsync((a, why) => prunedAtStart.set(a, why))
  .then((pruned) => {
    if (pruned.length > 0)
      console.error(
        `Cleared ${pruned.length} stale daemon(s): ${pruned.join(", ")}`,
      );
  })
  .catch((e: unknown) => {
    console.error(`[server] stale-daemon sweep failed: ${String(e)}`);
  });

void (async () => {
  await startupPrune;
  const m = await import("../../projects/environment-manager/restore-on-boot.js");
  let wait: number;
  try {
    if (!m.servicesRestoreOnBoot() || daemonsAtStart.length === 0) return;
    wait = m.servicesRestoreWaitSeconds();
  } catch (e) {
    serverLog(`  ⚠ ${(e as Error).message}`, "warn");
    return;
  }
  const listing = m.containerListingOnceReady({
    dockerNames: runningDockerNamesAsync,
    bases: runningContainerBasesAsync,
  });
  const needsDocker = m.shouldWaitForContainers(daemonsAtStart, {
    runtime: await m.containerRuntimeOnPath(),
  });
  const running = needsDocker
    ? await m.waitForContainers(wait, listing)
    : await runningContainerBasesAsync().catch(() => null);
  if (needsDocker && running === null)
    serverLog(
      `  ⚠ services after the restart: the container runtime didn't answer within ${wait} s; restoring anyway`,
      "warn",
    );
  const plan = await m.servicesToRestore(daemonsAtStart, {
    pruned: prunedAtStart,
    running,
  });
  const result = await m.restoreServicesOnBoot(plan, {
    enabled: true,
    isActive: (ws) => isWorkspaceActive(ws),
    forget: unregisterDaemon,
    exec: m.throughQueue(
      restartQueue({
        log: (line) => serverLog(line, "lifecycle"),
        store: () => notificationDeps().store,
      }),
      upInProcess,
    ),
    settleMs: queueConfig().gapMs,
    stillDown: async (_ws, addrs) =>
      m.stillDownOf(addrs, {
        records: listDaemons(),
        running: await listing().catch(() => null),
      }),
    health: async (ws, addr) => {
      const resolved = resolveService(addr, ws);
      if (!resolved) return null;
      const h = (await checkServiceHealth(resolved, "local")).health;
      return h === "ok" || h === "error" ? h : null;
    },
    log: (line, level) => serverLog(line, level ?? "lifecycle"),
  });
  restoreNote(notificationDeps().store, result);
  m.writeLastRestore(getStateDir(), result);
})().catch((e: unknown) =>
  serverLog(`  ⚠ services after the restart: ${String(e)}`, "warn"),
);

function upInProcess(workspace: string, addresses: string[]): Promise<number> {
  const url = new URL(
    `http://den.invalid/api/workspace/exec?cmd=up&workspace=${encodeURIComponent(workspace)}&addresses=${encodeURIComponent(addresses.join(","))}`,
  );
  return new Promise<number>((resolve, reject) => {
    let code = 1;
    let buf = "";
    const req = Object.assign(new EventEmitter(), {
      method: "GET",
      url: url.pathname + url.search,
      headers: {},
    }) as unknown as http.IncomingMessage;
    const res = {
      headersSent: false,
      writableEnded: false,
      setHeader: () => res,
      writeHead: () => res,
      write: (chunk: unknown) => {
        buf += String(chunk);
        let at: number;
        while ((at = buf.indexOf("\n\n")) >= 0) {
          const ev = buf.slice(0, at);
          buf = buf.slice(at + 2);
          if (!ev.startsWith("data: ")) continue;
          try {
            const o = JSON.parse(ev.slice(6)) as {
              type?: string;
              exitCode?: number;
              text?: string;
            };
            if (o.type === "done" && typeof o.exitCode === "number")
              code = o.exitCode;
            else if (
              (o.type === "line" || o.type === "error") &&
              typeof o.text === "string"
            )
              serverLog(`  ${workspace}: ${o.text}`, "lifecycle");
          } catch {
            /* empty */
          }
        }
        return true;
      },
      end: () => {
        res.writableEnded = true;
        resolve(code);
        return res;
      },
    } as unknown as http.ServerResponse & { writableEnded: boolean };
    handleWorkspaceRoutes(req, res, url.pathname, url, editors, github).catch(
      reject,
    );
  });
}

void (async () => {
  await new Promise<void>((resolve) =>
    setTimeout(resolve, DAEMON_SHUTDOWN_GRACE_MS),
  );
  const reaped = await reapDeadDaemons({
    listDaemons,
    resolveService,
    getActiveWorkspaces,
    checkServiceHealth: (service) => checkServiceHealth(service),
    unregisterDaemon,
    delay: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    retryDelayMs: DAEMON_RETRY_DELAY_MS,
    rootOf: daemonRootOf,
    staleReason: daemonStaleReason,
    runningContainers: runningContainerBasesAsync,
  });
  if (reaped.removed.length > 0)
    console.error(
      `Reaped ${reaped.removed.length} stopped daemon(s): ${reaped.removed.join(", ")}`,
    );
})();

function sweepEdgeAccess(): void {
  try {
    if (!hasEdgeBlock()) return;
    const cfg = readEdgeConfig();
    const r = sweepAccessLog(
      cfg.stateDir,
      cfg.accessLog ?? readAccessLogConfig(undefined),
    );
    if (r.dropped)
      serverLog(
        `Edge access log: dropped ${r.dropped} line(s) that weren't the edge's`,
      );
  } catch (e) {
    serverLog(`Edge access log sweep failed: ${(e as Error).message}`);
  }
}
sweepEdgeAccess();
setInterval(sweepEdgeAccess, EDGE_ACCESS_SWEEP_MS).unref();

try {
  if (dropStaleEnvTokenRecord({ stateDir: getStateDir() }))
    serverLog(
      "Sign-in token: the env secrets backend's value ended with Den's last run; dropped its record",
    );
} catch (e) {
  serverLog(`Sign-in token record check failed: ${(e as Error).message}`);
}

function sweepServiceLogs(): void {
  try {
    makeLogsPrivate(getServiceLogRoot());
    const rotated = sweepLogs(getServiceLogRoot());
    if (rotated.length > 0) {
      serverLog(
        `Rotated ${rotated.length} oversized log(s): ${rotated
          .map((p) => path.basename(path.dirname(p)) + "/" + path.basename(p))
          .join(", ")}`,
      );
    }
  } catch (e) {
    serverLog(`Log sweep failed: ${(e as Error).message}`);
  }
}
sweepServiceLogs();

function sweepReportShots(): void {
  try {
    const n = shotStore(getStateDir()).sweep(shotKeepDays(readUserConfig()));
    if (n) serverLog(`Report screenshots: deleted ${n} past their days`);
  } catch (e) {
    serverLog(`Report screenshot sweep failed: ${(e as Error).message}`);
  }
}
sweepReportShots();
setInterval(() => {
  sweepServiceLogs();
  sweepReportShots();
}, LOG_SWEEP_INTERVAL_MS).unref();

process.on("uncaughtException", (err) => {
  if (isLostOutputError(err) || outputLost()) return;
  console.error("[server] uncaught exception (continuing):", err);
});
process.on("unhandledRejection", (reason) => {
  if (isLostOutputError(reason) || outputLost()) return;
  console.error("[server] unhandled rejection (continuing):", reason);
});

try {
  for (const ws of getActiveWorkspaces()) graphOrder(ws);
  prewarmHealthTls();
} catch (e) {
  serverLog(`  ⚠ cache warm-up failed: ${(e as Error).message}`);
}

{
  const ignored = ignoredConfigWarning(WEB_AUTH);
  if (ignored) {
    pushLog("warn", `  ⚠ ${ignored}`);
    if (!outputLost()) process.stderr.write(`  ⚠ ${ignored}\n`);
  }
}
{
  const refusal = bindRefusal(BIND_HOST, {
    allowPlainHttpRemote: WEB_AUTH.allowPlainHttpRemote,
    fronted: edgeFronted(),
  });
  if (refusal) {
    console.error(`\n  ✗ ${refusal}\n`);
    process.exit(1);
  }
}
try {
  webSecret.ensure();
} catch (e) {
  serverLog(`  ⚠ web.secret could not be created: ${(e as Error).message}`);
}
try {
  sealNewTestInstall();
} catch (e) {
  serverLog(
    `  ⚠ the new test install couldn't be set up: ${(e as Error).message}`,
  );
}
try {
  if (!testInstallNow()) FIXTURE_SETUP_SECRET.drop();
} catch {
  FIXTURE_SETUP_SECRET.drop();
}
void initLoginPath({ timeoutMs: shellPathTimeoutMs() });
const ADDRESS_BEFORE = readWebUrl();
const ADDRESS = migrateWebUrl(() => {
  try {
    const ports = new Set([readWebPort(), PORT]);
    return webRouteFindings(readEdgeConfig(), ports).map((r) => ({
      url: r.url,
      from: "the edge route to this install",
      named: r.named,
    }));
  } catch {
    return undefined;
  }
});
if (ADDRESS && ADDRESS.url !== ADDRESS_BEFORE?.url) tellHubAddress(ADDRESS.url);
try {
  migrateSelfUpdate();
} catch (err) {
  console.error(
    `server_agent.self_update was not copied to user.yml (${err instanceof Error ? err.message : String(err)}); doctor says what holds`,
  );
}
const CRASH_GATE: Promise<void> = (() => {
  const stateDir = getStateDir();
  let web: unknown;
  try {
    web = readUserConfig().web;
  } catch {
    web = undefined;
  }
  const s = crashLoopSettings(web);
  const boot = recordBoot(stateDir, s);
  process.on("exit", (code) => {
    markStopped(stateDir);
    if (code === 0) markCleanStop(stateDir);
  });
  if (!boot.waitMs || !runByServiceManager()) return Promise.resolve();
  const secs = Math.round(boot.waitMs / 1000);
  const vars = { n: boot.crashes, m: s.minutes, s: secs };
  const text = `Den's web app stopped ${boot.crashes} times in ${s.minutes} minutes without a clean stop`;
  serverLog(`  ⚠ ${text}; it waits ${secs} s before it starts again.`, "warn");
  try {
    notificationDeps().store.add({
      kind: "service",
      subject: "record:den-web-crash-loop",
      scope: "workspace/den-server",
      text: `${text}; it waited ${secs} s before starting again`,
      msg: { key: "bell.m.crashLoop", vars },
      link: "/logs",
    });
  } catch {
    /* empty */
  }
  return new Promise((r) => setTimeout(r, boot.waitMs));
})();
void CRASH_GATE.then(() =>
  startAgentUpkeep((line) => serverLog(line, "lifecycle")),
);
try {
  registerDenProcess(getStateDir(), "server");
} catch (e) {
  serverLog(
    `could not record this server's pid: ${(e as Error).message}`, // words-ok: the server's own log
    "lifecycle",
  );
}
function syncEdgeProofAtStart(): void {
  const ports = new Set([PORT, readWebPortSafe()]);
  rotateEdgeProofAtStart({
    readConfig: readEdgeConfig,
    ports,
    onRotated: () => {
      const line =
        "Den rotated the edge's proof once, since agents can no longer read the edge's state folder. People stay signed in";
      serverLog(`  Edge: ${line}`, "lifecycle");
      recordAction(null, { verb: "edge-proof-rotated", detail: line });
    },
    warn: (m) => serverLog(`  ⚠ Edge: ${m}`, "warn"),
  });
  const r = syncEdgeProof(readEdgeConfig(), ports);
  if (r === "written")
    serverLog(
      "  Edge: Den's route now carries the edge's proof (its dynamic file)",
      "lifecycle",
    );
  else if (r === "rotated")
    serverLog(
      "  Edge: a new edge proof for this version; the edge's dynamic file carries it, the old one no longer works",
      "lifecycle",
    );
}

async function edgeAtStart(): Promise<void> {
  let cfg: ReturnType<typeof readEdgeConfig>;
  try {
    cfg = readEdgeConfig();
  } catch {
    EDGE_TRUST.starting = false;
    return;
  }
  const dir = cfg.stateDir;
  const out = await edgeStartRetrying(
    {
      servesApi: () => runningEdgeServesApi(cfg),
      stop: () => stopEdgeContainer(cfg),
      recreate: async () => {
        await runEdgeUp({
          rotateProof: true,
          log: (l) => serverLog(`  ${l}`, "lifecycle"),
        });
        markEdgeProofRotated(cfg);
        void EDGE_PEERS.refresh(true);
      },
      sync: syncEdgeProofAtStart,
      hold: (reason) => {
        try {
          holdEdgeTrust(dir, reason);
        } catch {
          EDGE_TRUST.held = reason;
        }
        serverLog(
          `  ⚠ Edge: ${reason}; nothing through the edge is believed until edge up succeeds (doctor)`,
          "warn",
        );
      },
      unsure: (reason) => {
        if (EDGE_UNSURE.unsure(reason))
          serverLog(
            `  ⚠ Edge: ${reason}; nothing through the edge is believed until it answers (asked again every edge.address_recheck_seconds)`,
            "warn",
          );
      },
      release: () => EDGE_UNSURE.release(),
      log: (l) => serverLog(`  Edge: ${l}`, "lifecycle"),
    },
    {
      everyMs: (cfg.addressRecheckSeconds ?? 60) * 1000,
      later: (fn, ms) => {
        EDGE_RECHECK.timer = setTimeout(fn, ms);
        EDGE_RECHECK.timer.unref();
      },
      stopped: () => EDGE_RECHECK.stopped,
    },
  );
  EDGE_TRUST.starting = false;
  if (out === "recreated")
    serverLog(
      "  Edge: recreated without Traefik's API, with a new proof",
      "lifecycle",
    );
}

void CRASH_GATE.then(() =>
  startLogoutWatch((line) => serverLog(line, "lifecycle")),
);
try {
  gates();
} catch (e) {
  serverLog(`gate store: ${(e as Error).message}`, "lifecycle");
}
void CRASH_GATE.then(() => {
  server.listen(PORT, BIND_HOST, () => {
    startLagWatch();
    void printBanner(ADDRESS ?? readWebUrl());
    syncTestAnnouncement();
    void serverBack();
    startUpdateCheck();
    startHeldWritesBell();
    startEnvHoldAsk();
    void pruneDeadSnapshots()
      .then((n) => {
        if (n > 0) serverLog(`Pruned ${n} orphaned log-history snapshot(s)`);
      })
      .catch((e: unknown) =>
        serverLog(`Log-history snapshot prune failed: ${String(e)}`),
      );
    startSandboxOnAsk();
    void ownerNameFromGithub({
      api: GITHUB.api,
      fake: GITHUB.fake,
      timeoutMs: WEB_AUTH.ownerNameTimeoutSeconds * 1000,
      onSkip: (why) =>
        serverLog(
          `  Owner's GitHub display name not kept: ${why}`,
          "lifecycle",
        ),
    }).then((n) => {
      if (n) serverLog("  Owner's GitHub display name kept", "lifecycle");
    });
    void startBridgeListener().catch((e: unknown) =>
      serverLog(`  ⚠ Docker bridge listener: ${(e as Error).message}`, "warn"),
    );
    void edgeAtStart().catch((e: unknown) => {
      EDGE_TRUST.starting = false;
      EDGE_TRUST.held = (e as Error).message;
    });
    startContextWatch({ log: (l) => serverLog(`  ${l}`, "warn") });
    try {
      noteKeepRunningOffer(notificationDeps().store, getStateDir(), {
        installed: installedServiceMode,
        keep: () => agentsKeepRunningAfterLogout(),
      });
    } catch {
      /* empty */
    }
    void import("../../shared/agents/heal-workspace.js").then(async (m) => {
      const { isServerScope } =
        await import("../../shared/agents/server-agent.js");
      try {
        const n = m.healRecordWorkspaces(
          getStateDir(),
          readWorkspacesFile().workspaces,
          isServerScope,
        );
        if (n.length)
          serverLog(`  Moved ${n.length} agent(s) to their project's new key`);
      } catch {
        /* empty */
      }
    });
    const hubChecked = import("../../hub-link/hub-change.js")
      .then(async (m) => m.hubChangeAtStart(await m.defaultHubChangeDeps()))
      .then((r) => {
        if (r.kind === "change")
          serverLog("  Hub changed: the earlier Hub's state is archived");
      })
      .catch((e: unknown) =>
        serverLog(
          `  ⚠ Hub change check: ${String((e as Error)?.message ?? e).slice(0, 200)}`,
          "warn",
        ),
      );
    void hubChecked
      .then(() => import("./hub-sync-service.js"))
      .then((m) => {
        let every = 30;
        let names = 300;
        let retry = 30;
        try {
          const c = readHubConfig();
          every = c?.syncCheckSeconds ?? 30;
          names = c?.namesCheckSeconds ?? 300;
          retry = c?.mcpRetrySeconds ?? 30;
        } catch {
          /* empty */
        }
        m.startProjectSync(every);
        m.startHubNameRefresh(names);
        m.startMcpReconnect(retry, () => {
          try {
            return readHubConfig()?.mcpRetryAttempts ?? 0;
          } catch {
            return 0;
          }
        });
      });
    void hubChecked
      .then(() => import("../../hub-link/hub-delivery-service.js"))
      .then((m) => {
        let cfg: ReturnType<typeof readHubConfig> = null;
        try {
          cfg = readHubConfig();
        } catch {
          /* empty */
        }
        void m.startDeliveries({
          heartbeatSeconds: cfg?.deliveryHeartbeatSeconds ?? 15,
          pollSeconds: cfg?.deliveryPollSeconds ?? 30,
          heldNoteSeconds: cfg?.deliveryHeldNoteSeconds ?? 60,
          stateTimeoutSeconds: cfg?.deliveryStateTimeoutSeconds ?? 60,
          typeTimeoutSeconds: cfg?.deliveryTypeTimeoutSeconds ?? 120,
          heldBellMinutes: cfg?.deliveryHeldBellMinutes ?? 5,
          answerMinutes: cfg?.deliveryAnswerMinutes ?? 30,
          waiting: deliveryHeldIds,
          waitingWhy: (agent) =>
            pausedAgents().has(agent)
              ? "paused"
              : (waitingReasons().get(agent) ?? null),
          log: (l) => serverLog(`  ${l}`, "warn"),
        });
      });
    void hubChecked
      .then(() => import("../../hub-link/hub-tools-service.js"))
      .then((m) =>
        m.startHubToolsWatch({
          waiting: typingHeldIds,
          log: (l) => serverLog(`  ${l}`, "warn"),
        }),
      );
    void import("../../gate/verify-schedule-routes.js").then((m) =>
      m.startVerifySchedules(scheduleDeps()),
    );
    void hubChecked
      .then(() => import("../../gate/gate-notices.js"))
      .then((m) =>
        m.startGateNotices({
          store: gates,
          docker: realDocker(),
          install: path.resolve(getStateDir()),
          projectOf: (agent) =>
            readAgentRecord(getStateDir(), agent)?.workspace ?? null,
          relay: async (dv) =>
            (await import("../../hub-link/hub-delivery-service.js")).relayMessage(dv),
          bell: (n) => {
            notificationDeps().store.add(n);
          },
          log: (l) => serverLog(`  ${l}`, "warn"),
        }),
      );
    void hubChecked
      .then(() =>
        Promise.all([
          import("../../apps/app-feed-service.js"),
          import("../../hub-link/hub-delivery-service.js"),
          import("../../secrets/stores/index.js"),
        ]),
      )
      .then(([m, dl, sec]) =>
        m.startAppFeeds({
          projects: () => {
            try {
              return Object.keys(readWorkspacesFile().workspaces ?? {});
            } catch {
              return [];
            }
          },
          feedsOf: (ws) => workspaceEventFeedsRaw(ws),
          agentProject: (agent) =>
            readAgentRecord(getStateDir(), agent)?.workspace ?? null,
          secret: async (ref) => {
            const sref = sec.namedSecretRef(ref);
            if (!sref) return null;
            return sec.getSecretsProvider().get(sref);
          },
          relay: (dv) => dl.relayMessage(dv),
          seen: (id) => dl.relaySeen(id),
          holds: (id) => dl.relayHolds(id),
          limits: () => {
            const e = embedSettings(readUserConfig());
            return {
              maxStreams: e.feed_max_streams,
              eventMaxKb: e.feed_event_max_kb,
              perMinute: e.feed_events_per_minute,
              keepEvents: e.feed_keep_events,
              readMaxKb: e.feed_read_max_kb,
              listTimeoutSeconds: e.feed_list_timeout_seconds,
              listMaxMb: e.feed_list_max_mb,
            };
          },
          bell: (n) => {
            notificationDeps().store.add(n);
          },
          stateDir: getStateDir(),
          log: (l) => serverLog(`  ${l}`, "warn"),
        }),
      );
    let landedRelay: ((id: string) => boolean) | undefined;
    void import("../../hub-link/hub-delivery-service.js").then((h) => (landedRelay = h.relayLanded));
    void hubChecked.then(() => import("../../github/github-watch-service.js"))
      .then((m) =>
        m.startGithubWatch({
          relay: async (dv) =>
            (await import("../../hub-link/hub-delivery-service.js")).relayMessage(dv),
          landed: (id) => landedRelay?.(id) ?? false,
          log: (l) => serverLog(`  ${l}`, "warn"),
        }),
      )
      .then(async () => {
        const watch = await import("../../github/github-watch-service.js");
        const { ghGraphql } = await import("../../github/watch/gh-http.js");
        const { runGh } = await import("../../reports/report-routes.js");
        (await import("../../coach/stuck-watch.js")).startStuckWatch({
          stateDir: getStateDir(),
          settings: coachSettingsNow,
          repos: () =>
            releaseService
              .config()
              .repos.map((r) => releaseService.slug(r.name)),
          query: ghGraphql(runGh),
          mayCall: () => !watch.githubWatcher().paused(),
          bell: () => notificationDeps().store,
        });
        (await import("../../projects/managed-files/managed-run.js")).startManagedFilesFor(watch.githubWatcher(), () => notificationDeps().store);
      });
    void hubChecked
      .then(() => import("../../hub-link/hub-agent-tokens.js"))
      .then((m) =>
        m.startAgentTokenRevokeRetry(
          async () => {
            const { readHubConfig, readHubToken } =
              await import("../../hub-link/hub.js");
            const cfg = readHubConfig();
            const token = cfg ? await readHubToken(cfg) : null;
            return cfg && token ? { url: cfg.url, token } : null;
          },
          (l) => serverLog(`  [hub] ${l}`, "warn"),
        ),
      );
  });
});

async function serverBack(): Promise<void> {
  const m = takeRestartMarker(getStateDir());
  if (!m) return;
  const version = engineVersion() ?? "?";
  let update: import("../../updates/den-update.js").LastUpdate | null = null;
  try {
    update = (await import("../../updates/den-update.js")).lastUpdate(getStateDir());
  } catch {
    /* empty */
  }
  const text = backMessage(m, version, process.pid, update);
  let told = "nobody to tell";
  if (m.agent === SERVER_AGENT_ID) {
    try {
      const ops = await import("../../agents/agent-ops.js");
      const { webDeps } = await import("../../agents/agent-routes.js");
      const d = webDeps();
      const agentName = serverAgentName(product().title);
      told = await tellBack(text, {
        state: () => ops.serverAgentInputState(d),
        type: (t) => ops.typeIntoAgent(d, SERVER_AGENT_ID, t),
        dialog: () => ops.serverAgentDialogOpen(d),
        held: () => {
          serverLog(
            `  Back from a restart: the note to ${agentName} waits for its person's dialog`,
            "lifecycle",
          );
          try {
            backNoteHeldNote(
              notificationDeps().store,
              product().title,
              agentName,
            );
          } catch {
            /* empty */
          }
        },
        cleared: () => {
          try {
            notificationDeps().store.remove(
              (x) => x.subject === BACK_NOTE_HELD_SUBJECT,
            );
          } catch {
            /* empty */
          }
        },
        waitMs: restartWaitSeconds() * 1000,
      });
    } catch (e) {
      told = `not told: ${(e as Error).message}`;
    }
  }
  recordAction(
    null,
    {
      verb: "server-back",
      detail: `on ${version} (pid ${process.pid}), was ${m.fromVersion}${m.fromPid ? ` (pid ${m.fromPid})` : ""}: ${m.reason} [${m.id}]; ${m.agent ? `agent:${m.agent}` : "the asker"} ${told}`,
    },
    m.agent ? `agent:${m.agent}` : undefined,
  );
  serverLog(`  Back from a restart: ${m.reason} (${told})`, "lifecycle");
  if (m.rolledBack)
    try {
      notificationDeps().store.add({
        kind: "service",
        subject: `record:den-update-${m.fromVersion}`,
        scope: "workspace/den-server",
        text: `Den ${m.fromVersion} didn't come up here and went back to ${version}: ${m.reason}`,
        msg: {
          key: "bell.m.rolledBack",
          vars: { v: m.fromVersion, from: version, why: m.reason },
        },
        link: "/server-agent",
      });
    } catch {
      /* empty */
    }
}

function updateCheckSettings(): {
  server_agent_self_update_from: "user" | "org" | "default";
  update_check: import("../../updates/update-check.js").CheckState | null;
} {
  let from: "user" | "org" | "default" = "default";
  try {
    from = readServerAgentConfig().selfUpdateFrom;
  } catch {
    /* empty */
  }
  return {
    server_agent_self_update_from: from,
    update_check: readCheckStateSync(getStateDir()),
  };
}

function updateAskTtlMs(): number {
  return Math.max(24 * 60 * 60_000, heldWriteWaitMinutes() * 60_000);
}
const UPDATE_UNDER_WAY = new Set(["installing", "watching", "rolling_back"]);

let autoRestartHold: ((keepAlive: () => void) => Promise<void>) | null = null;

function startUpdateCheck(): void {
  let every: number;
  try {
    every = readServerAgentConfig().updateCheckMs;
  } catch (e) {
    serverLog(`  ⚠ update check off: ${(e as Error).message}`, "warn");
    return;
  }
  const everyMinutes = Math.round(every / 60_000);
  const startedAt = Date.now();
  const before = readCheckStateSync(getStateDir());
  const firstMs = firstCheckDelay(before, every, startedAt);
  const noteState = (last?: import("../../updates/update-check.js").CheckState["last"]) =>
    void import("../../updates/update-check.js")
      .then((m) => {
        const was = last ?? m.readCheckState(getStateDir())?.last;
        m.writeCheckState(getStateDir(), {
          everyMinutes,
          next: every ? new Date(Date.now() + every).toISOString() : null,
          ...(was ? { last: was } : {}),
        });
      })
      .catch(() => {
        /* empty */
      });
  try {
    writeCheckStateSync(getStateDir(), {
      everyMinutes,
      next:
        firstMs === null ? null : new Date(startedAt + firstMs).toISOString(),
      ...(before?.last ? { last: before.last } : {}),
    });
  } catch {
    /* empty */
  }
  try {
    const have = engineVersion();
    if (have) notificationDeps().store.remove((n) => staleUpdateAsk(n, have));
  } catch {
    /* empty */
  }
  if (!every) return;
  let busy = false;
  let updating = false;
  const agentWaitWhy = async (
    pastPerson: boolean,
  ): Promise<UpdateWait | null> => {
    const w = attentionWaiting().get(SERVER_AGENT_ID);
    const onPerson = w === "permission" || w === "asked";
    if (onPerson && !pastPerson) return w;
    if (approvals?.queue.pending().length) return "approval";
    if (onPerson) return null;
    const ops = await import("../../agents/agent-ops.js");
    const { webDeps } = await import("../../agents/agent-routes.js");
    return (await ops.serverAgentInputState(webDeps())) === "busy"
      ? "busy"
      : null;
  };
  const updateWaitWhy = async (
    pastPerson = false,
  ): Promise<UpdateWait | null> => {
    if (updating) return "updating";
    const u = await import("../../updates/den-update.js");
    const last = u.readUpdateState(getStateDir());
    if (
      last &&
      UPDATE_UNDER_WAY.has(last.state) &&
      Date.now() - Date.parse(last.at) < 60 * 60_000
    )
      return "updating";
    return agentWaitWhy(pastPerson);
  };
  const tick = async (): Promise<void> => {
    if (busy) return;
    busy = true;
    try {
      writeCheckStateSync(
        getStateDir(),
        tickBegun(
          readCheckStateSync(getStateDir()),
          everyMinutes,
          every,
          Date.now(),
        ),
      );
    } catch {
      /* empty */
    }
    try {
      const u = await import("../../updates/den-update.js");
      const { updateCheck } = await import("../../updates/update-check.js");
      check ??= updateCheck({
        running: () => engineVersion() ?? null,
        latest: () =>
          u.npmViewVersion(
            u.npmCommand(),
            `${ENGINE_PACKAGE}@latest`,
            getDistRoot(),
          ),
        pinned: () => {
          try {
            const pkg = JSON.parse(
              fs.readFileSync(path.join(getDistRoot(), "package.json"), "utf8"),
            ) as { dependencies?: Record<string, string> };
            const pin = pkg.dependencies?.[ENGINE_PACKAGE];
            if (!pin) return null;
            return semver.valid(pin) ?? semver.minVersion(pin)?.version ?? null;
          } catch {
            return null;
          }
        },
        role: () => readServerAgentConfig().role,
        mode: () => (selfUpdateAuto() ? "auto" : "ask"),
        cantUpdate: () =>
          u.updateProblem(getDistRoot(), getEngineRoot(), ENGINE_PACKAGE),
        last: () => u.readUpdateState(getStateDir()),
        idle: async () => (await updateWaitWhy()) === null,
        waitWhy: () => updateWaitWhy(),
        waitPast: () => updateWaitWhy(true),
        security: (version) =>
          u.npmViewSecurity(
            u.npmCommand(),
            ENGINE_PACKAGE,
            version,
            getDistRoot(),
          ),
        securitySkipsQuestions: () => {
          try {
            return readServerAgentConfig().securityUpdateSkipsQuestions;
          } catch {
            return true;
          }
        },
        securitySkipsBusy: () => {
          try {
            return readServerAgentConfig().securityUpdateSkipsBusy;
          } catch {
            return true;
          }
        },
        securityNote: (version) => {
          try {
            securityUpdateNote(
              notificationDeps().store,
              product().title,
              serverAgentName(product().title),
              version,
            );
          } catch {
            /* empty */
          }
        },
        waitChecks: () => {
          try {
            return readServerAgentConfig().updateWaitChecks;
          } catch {
            return 2;
          }
        },
        log: (line) => {
          serverLog(`  ${line}`, "lifecycle");
          recordAction(null, { verb: "den-update-check", detail: line });
        },
        waitWhat: () => attentionDetail(SERVER_AGENT_ID),
        waitNote: (version, why, needs, at) => {
          try {
            updateWaitNotes(notificationDeps().store, product().title).note(
              version,
              why,
              needs,
              at,
            );
          } catch {
            /* empty */
          }
        },
        waitDone: () => {
          try {
            updateWaitNotes(notificationDeps().store, product().title).done();
          } catch {
            /* empty */
          }
        },
        pinState: () =>
          new Promise((resolve) =>
            execFile(
              "git",
              [
                "-C",
                getDistRoot(),
                "status",
                "--porcelain",
                "--",
                "package.json",
                "package-lock.json",
              ],
              { timeout: 10_000 },
              (err, out) =>
                resolve(
                  err ? null : String(out).trim() ? "uncommitted" : "committed",
                ),
            ),
          ),
        pinNote: (version, why) => {
          try {
            const allow = why === "permission" || why === "approval";
            notificationDeps().store.add({
              kind: "service",
              subject: "record:den-pin",
              scope: "workspace/den-server",
              text: allow
                ? `${product().title} ${version} runs here, but its new pin isn't committed: the ${product().title} agent is waiting on your Allow`
                : `${product().title} ${version} runs here, but its new pin isn't committed in the distribution's folder`,
              msg: {
                key: allow
                  ? "bell.m.pinNotCommittedAllow"
                  : "bell.m.pinNotCommitted",
                vars: { v: version },
              },
              link: "/server-agent",
            });
          } catch {
            /* empty */
          }
        },
        pinDone: () => {
          try {
            notificationDeps().store.withdraw("record:den-pin", "service");
          } catch {
            /* empty */
          }
        },
        pinCommit: (version) => runPinCommit(version, true),
        pinNotice: (s) => void pinBellNotice(s),
        update: async (version, reason, opts) => {
          const ap = approvalDeps();
          const a = ap.actions.den_update;
          const ok = await a.check({ version, reason });
          if (!ok.ok) return { ok: false, error: ok.error };
          updating = true;
          autoRestartHold = async (keepAlive) => {
            const { holdRestart, restartedWhileWorkingNote } =
              await import("../../updates/update-check.js");
            let maxMs = 900_000;
            try {
              maxMs = readServerAgentConfig().updateRestartWaitMs;
            } catch {
              /* empty */
            }
            await holdRestart({
              waitWhy: () => agentWaitWhy(!!opts?.security),
              maxMs,
              keepAlive,
              log: (line) => {
                serverLog(`  ${line}`, "lifecycle");
                recordAction(null, { verb: "den-update-check", detail: line });
              },
              timedOut: () => {
                try {
                  restartedWhileWorkingNote(
                    notificationDeps().store,
                    product().title,
                    serverAgentName(product().title),
                    version,
                  );
                } catch {
                  /* empty */
                }
              },
            });
          };
          try {
            const r = (await a.run(ok.args, {
              id: "update-check",
              decidedBy: "auto:server_agent.self_update: auto",
            })) as {
              ok?: boolean;
              error?: unknown;
              rollbackFailed?: import("../../updates/den-update.js").RollbackFailed;
            };
            return r.ok
              ? { ok: true }
              : {
                  ok: false,
                  error: String(r.error ?? "not updated"),
                  ...(r.rollbackFailed
                    ? { rollbackFailed: r.rollbackFailed }
                    : {}),
                };
          } finally {
            updating = false;
            autoRestartHold = null;
          }
        },
        ask: async (version, reason) => {
          const ap = approvalDeps();
          try {
            if (!ap.enabled()) return false;
          } catch {
            return false;
          }
          const ok = await ap.actions.den_update.check({ version, reason });
          if (!ok.ok) return false;
          try {
            const a = ap.queue.request({
              actor: "den:update-check",
              action: "den_update",
              args: ok.args,
              summary: ok.summary,
              params: ok.params,
              details: ok.details,
              ttlMs: updateAskTtlMs(),
            });
            recordAction(null, {
              verb: "approval-ask",
              detail: `den_update: ${a.summary} [${a.id}]`,
            });
            return true;
          } catch {
            return false;
          }
        },
        notice: (version, text, msg) => {
          try {
            const store = notificationDeps().store;
            const ask = msg.key === "bell.m.updateOut";
            if (ask) store.remove(isUpdateAsk);
            store.add({
              kind: ask ? "decision" : "service",
              subject: `record:den-update-${version}`,
              scope: "workspace/den-server",
              text,
              msg,
              link: "/server-agent",
            });
          } catch {
            /* empty */
          }
        },
      });
      const r = await check.tick();
      noteState({ at: new Date().toISOString(), ...r });
      if (r.did !== "current" && r.did !== "skipped")
        serverLog(
          `  update check: ${r.did} ${r.version}${r.did === "failed" ? `: ${r.why}` : ""}`,
          "lifecycle",
        );
    } catch (e) {
      serverLog(`  ⚠ update check: ${(e as Error).message}`, "warn");
    } finally {
      busy = false;
    }
  };
  let check: import("../../updates/update-check.js").UpdateCheck | undefined;
  scheduleUpdateChecks({
    every,
    prev: before,
    now: startedAt,
    tick: () => void tick(),
    timers: {
      once: (fn, ms) => void setTimeout(fn, ms).unref(),
      every: (fn, ms) => void setInterval(fn, ms).unref(),
    },
  });
  void import("../../updates/den-update.js").then((u) => {
    const have = engineVersion();
    const first = u.readUpdateState(getStateDir());
    if (!have || !first || first.to !== have) return;
    if (first.state !== "watching" && first.state !== "good") return;
    let waitMs = UPDATE_WAIT_SECONDS_DEFAULT * 1000;
    try {
      waitMs = readServerAgentConfig().updateWaitMs;
    } catch {
      /* empty */
    }
    const until = Date.now() + waitMs + 60_000;
    const poll = () => {
      const s = u.readUpdateState(getStateDir());
      if (s?.to === have && s.state === "good") return void tick();
      if (s?.to === have && s.state === "watching" && Date.now() < until)
        setTimeout(poll, 5_000).unref();
    };
    poll();
  });
}

async function bannerAddressLines(
  address: { url: string } | null,
): Promise<string[]> {
  if (!address) return [`  Web UI  →  ${notSetLine(product().cli)}`];
  let domains: string[] = [];
  try {
    domains = hasEdgeBlock() ? edgeDomains(readEdgeConfig()) : [];
  } catch {
    domains = [];
  }
  if (!isEdgeAddress(address.url, domains))
    return [`  Web UI  →  ${address.url}`];
  const words = {
    lang: cliLanguage(),
    title: readBrand().name,
    cli: product().cli,
  };
  let said: ReturnType<typeof statedAddress> = {
    address: null,
    unchecked: address.url,
  };
  try {
    const secret = webSecret.current();
    said = statedAddress(
      await checkAddress({
        webPort: PORT,
        wanted: address.url,
        key: secret ? identityKey(secret) : null,
        cli: product().cli,
        settings: addressCheckSettings(),
      }),
      true,
    );
  } catch {
    /* empty */
  }
  if (!said.unchecked) return [`  Web UI  →  ${said.address ?? address.url}`];
  const why = edgeUncheckedLine(said.unchecked, words);
  return said.address
    ? [`  Web UI  →  ${said.address}`, `  ${why}`]
    : [`  Web UI  →  ${why}`];
}

async function printBanner(address: { url: string } | null): Promise<void> {
  const pkgVersion = engineVersion() ?? "?";

  console.log();
  for (const line of DEN_BANNER_LINES) {
    console.log(`\x1b[36m${line}\x1b[0m`);
  }
  console.log();
  console.log(`  ${DEN_SUBTITLE.trim()}`);
  console.log(`  v${pkgVersion}`);
  console.log();
  for (const line of await bannerAddressLines(address)) console.log(line);
  console.log();
  for (const w of secretsConfigWarnings()) serverLog(`  ⚠ ${w}`);
  checkEdgeExposure();
  readEdgeNetworks();
}


async function stopDaemons(): Promise<void> {
  const daemons = listDaemons();
  if (daemons.length === 0) return;

  console.log("\nStopping services…");

  const isTTY = process.stdout.isTTY;
  const total = daemons.length;

  if (isTTY) {
    for (const d of daemons) {
      process.stdout.write(`  ⏳ ${d.address}\n`);
    }

    const updateLine = (idx: number, mark: string, suffix: string): void => {
      const movesUp = total - idx;
      process.stdout.write(
        `\x1b[${movesUp}A` +
          `\r\x1b[2K` +
          `  ${mark} ${daemons[idx].address}${suffix}` +
          `\x1b[${movesUp}E`,
      );
    };

    await Promise.allSettled(
      daemons.map(
        (d, i) =>
          new Promise<void>((resolve) => {
            runServiceCommand({
              address: d.address,
              command: "down",
              onLine: () => {},
              onClose: (exitCode) => {
                updateLine(
                  i,
                  exitCode === 0 ? "✓" : "✗",
                  exitCode !== 0 ? ` (exit ${exitCode})` : "",
                );
                resolve();
              },
            });
          }),
      ),
    );
    process.stdout.write("\n");
  } else {
    await Promise.allSettled(
      daemons.map(
        (d) =>
          new Promise<void>((resolve) => {
            process.stdout.write(`  ↓ ${d.address}\n`);
            runServiceCommand({
              address: d.address,
              command: "down",
              onLine: () => {},
              onClose: (exitCode) => {
                process.stdout.write(
                  `  ${exitCode === 0 ? "✓" : "✗"} ${d.address}\n`,
                );
                resolve();
              },
            });
          }),
      ),
    );
  }

  console.log("Services stopped.");
}

async function handleShutdown(signal: string): Promise<void> {
  clearSudoShims();
  EDGE_RECHECK.stopped = true;
  EDGE_PEERS.stop();
  if (EDGE_RECHECK.timer) clearTimeout(EDGE_RECHECK.timer);
  let daemons: ReturnType<typeof listDaemons>;
  try {
    daemons = listDaemons();
  } catch (e) {
    console.error(
      `\n[server] ${signal}: cannot read the running-services registry ` +
        `(${(e as Error).message}); exiting and leaving any services running.`,
    );
    process.exit(0);
  }
  if (daemons.length === 0) {
    process.exit(0);
  }

  const isTTY = process.stdin.isTTY && signal !== "SIGPIPE";

  if (!isTTY) {
    console.log(
      `\n${product().title} web received ${signal}; leaving ${daemons.length} running service${daemons.length === 1 ? "" : "s"} alive.`,
    );
    process.exit(0);
  }

  console.log(`\nRunning services (started by ${product().cli}):`);
  for (const d of daemons) {
    const age = Math.round((Date.now() - d.startedAt.getTime()) / 1000);
    console.log(`  • ${d.address}  (up ${age}s)`);
  }

  process.stdout.write("\nStop these services before exiting? [Y/n] ");

  if (process.stdin.setRawMode) process.stdin.setRawMode(false);
  process.stdin.resume();

  await new Promise<void>((resolve) => {
    process.stdin.once("data", async (chunk) => {
      const answer = chunk.toString().trim().toLowerCase();
      if (answer === "" || answer === "y" || answer === "yes") {
        await stopDaemons();
      } else {
        console.log("Leaving services running.");
      }
      resolve();
    });
  });

  process.exit(0);
}

function shutdownOn(signal: string): void {
  handleShutdown(signal).catch((e: unknown) => {
    console.error(`[server] ${signal}: shutdown failed (exiting):`, e);
    process.exit(1);
  });
}

function beginShutdown(signal: string): void {
  requestShutdown(signal, shutdownOn, {
    interactive: Boolean(process.stdin.isTTY) && signal !== "SIGPIPE",
  });
}

process.on("SIGINT", () => {
  if (!outputLost()) console.log("");
  beginShutdown("SIGINT");
});

process.on("SIGTERM", () => {
  beginShutdown("SIGTERM");
});

function requestSettings(): {
  keepMs: number;
  maxEntries: number;
  maxAnswerBytes: number;
} {
  const pos = (v: unknown): number | undefined => {
    const n = Number(v);
    return v !== undefined && v !== null && Number.isFinite(n) && n > 0
      ? n
      : undefined;
  };
  try {
    const u = readUserConfig();
    const old = pos(u.ui?.request_memory_seconds);
    return {
      keepMs: (pos(u.requests?.keep_minutes) ?? (old ? old / 60 : 15)) * 60_000,
      maxEntries: pos(u.requests?.max_entries) ?? 2000,
      maxAnswerBytes: (pos(u.requests?.max_answer_kb) ?? 256) * 1024,
    };
  } catch {
    return {
      keepMs: 15 * 60_000,
      maxEntries: 2000,
      maxAnswerBytes: 256 * 1024,
    };
  }
}
const REQUEST_LEDGER = createRequestLedger({
  ttlMs: () => requestSettings().keepMs,
  maxEntries: () => requestSettings().maxEntries,
  maxAnswerBytes: () => requestSettings().maxAnswerBytes,
  file: path.join(getStateDir(), "requests.json"),
  log: (line) => serverLog(`  ${logTimestamp()}  ${line}`, "request"),
});

function restartWaitSeconds(): number {
  return uiRestartWaitSeconds();
}
